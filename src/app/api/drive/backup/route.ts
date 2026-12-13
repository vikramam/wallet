import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { isGoogleAuthConfigured } from "@/auth";

const DRIVE_BACKUP_NAME = "docvault-backup.docvault";
const DRIVE_FILES_API = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files";

async function getGoogleToken(req: NextRequest): Promise<string | null> {
  const secret =
    process.env.AUTH_SECRET || "local-dev-only-secret-change-in-vercel";
  const proto =
    req.headers.get("x-forwarded-proto") ||
    req.nextUrl.protocol.replace(":", "");
  const isSecure = proto === "https";

  let token = await getToken({ req, secret, secureCookie: isSecure });
  if (!token) {
    token = await getToken({ req, secret, secureCookie: !isSecure });
  }
  if (!token || typeof token.accessToken !== "string" || token.error) {
    return null;
  }
  return token.accessToken;
}

async function findExistingBackup(accessToken: string): Promise<{
  id: string;
  modifiedTime?: string;
  size?: string;
} | null> {
  const q = encodeURIComponent(
    `name='${DRIVE_BACKUP_NAME}' and trashed=false`
  );
  const res = await fetch(
    `${DRIVE_FILES_API}?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime,size)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive lookup failed: ${errText}`);
  }
  const data = (await res.json()) as {
    files?: Array<{ id: string; modifiedTime?: string; size?: string }>;
  };
  return data.files?.[0] ?? null;
}

export async function GET(req: NextRequest) {
  if (!isGoogleAuthConfigured) {
    return Response.json(
      { configured: false, signedIn: false, backup: null },
      { status: 200 }
    );
  }

  const accessToken = await getGoogleToken(req);
  if (!accessToken) {
    return Response.json(
      { configured: true, signedIn: false, backup: null },
      { status: 200 }
    );
  }

  const action = req.nextUrl.searchParams.get("action") || "status";

  try {
    const existing = await findExistingBackup(accessToken);

    if (action === "download") {
      if (!existing) {
        return Response.json(
          { error: "No encrypted backup found in Google Drive." },
          { status: 404 }
        );
      }
      const fileRes = await fetch(
        `${DRIVE_FILES_API}/${existing.id}?alt=media`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        }
      );
      if (!fileRes.ok || !fileRes.body) {
        return Response.json(
          { error: "Failed to download backup from Google Drive." },
          { status: 502 }
        );
      }
      return new Response(fileRes.body, {
        status: 200,
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename="${DRIVE_BACKUP_NAME}"`,
        },
      });
    }

    return Response.json({
      configured: true,
      signedIn: true,
      backup: existing
        ? {
            id: existing.id,
            modifiedTime: existing.modifiedTime,
            sizeBytes: Number(existing.size || 0),
          }
        : null,
    });
  } catch (err) {
    return Response.json(
      {
        configured: true,
        signedIn: true,
        error: err instanceof Error ? err.message : "Drive error",
      },
      { status: 502 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isGoogleAuthConfigured) {
    return Response.json(
      { error: "Google OAuth environment variables are not configured." },
      { status: 503 }
    );
  }

  const accessToken = await getGoogleToken(req);
  if (!accessToken) {
    return Response.json(
      { error: "Please sign in with Google first." },
      { status: 401 }
    );
  }

  const action = req.nextUrl.searchParams.get("action") || "upload";

  try {
    if (action === "init-upload") {
      const body = (await req.json().catch(() => ({}))) as {
        size?: number;
        origin?: string;
      };
      const origin =
        body.origin ||
        req.headers.get("origin") ||
        `${req.headers.get("x-forwarded-proto") || "https"}://${req.headers.get("host") || ""}`;

      const existing = await findExistingBackup(accessToken);
      const initHeaders: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
        "X-Upload-Content-Type": "application/octet-stream",
      };
      if (typeof body.size === "number" && body.size > 0) {
        initHeaders["X-Upload-Content-Length"] = String(body.size);
      }
      if (origin) {
        initHeaders["Origin"] = origin;
      }

      const initRes = existing
        ? await fetch(
            `${DRIVE_UPLOAD_API}/${existing.id}?uploadType=resumable&fields=id,modifiedTime,size`,
            {
              method: "PATCH",
              headers: initHeaders,
            }
          )
        : await fetch(
            `${DRIVE_UPLOAD_API}?uploadType=resumable&fields=id,modifiedTime,size`,
            {
              method: "POST",
              headers: {
                ...initHeaders,
                "Content-Type": "application/json; charset=UTF-8",
              },
              body: JSON.stringify({
                name: DRIVE_BACKUP_NAME,
                parents: ["appDataFolder"],
                mimeType: "application/octet-stream",
              }),
            }
          );

      if (!initRes.ok) {
        const errText = await initRes.text();
        return Response.json(
          { error: `Failed to initialize Drive upload: ${errText}` },
          { status: 502 }
        );
      }

      const uploadUrl = initRes.headers.get("location");
      if (!uploadUrl) {
        return Response.json(
          { error: "Google Drive did not return a resumable upload URL." },
          { status: 502 }
        );
      }

      return Response.json({ ok: true, uploadUrl });
    }

    const encryptedPayload = await req.text();
    if (!encryptedPayload.includes('"DOCVAULT_V1"')) {
      return Response.json(
        { error: "Rejected: only client-encrypted DOCVAULT_V1 payloads are accepted." },
        { status: 400 }
      );
    }

    const existing = await findExistingBackup(accessToken);

    if (existing) {
      const updateRes = await fetch(
        `${DRIVE_UPLOAD_API}/${existing.id}?uploadType=media&fields=id,modifiedTime,size`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/octet-stream",
          },
          body: encryptedPayload,
        }
      );
      if (!updateRes.ok) {
        const errText = await updateRes.text();
        return Response.json(
          { error: `Drive update failed: ${errText}` },
          { status: 502 }
        );
      }
      const updated = await updateRes.json();
      return Response.json({ ok: true, backup: updated });
    }

    const boundary = `docvault_${crypto.randomUUID().replace(/-/g, "")}`;
    const metadata = JSON.stringify({
      name: DRIVE_BACKUP_NAME,
      parents: ["appDataFolder"],
      mimeType: "application/octet-stream",
    });

    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/octet-stream\r\n\r\n` +
      `${encryptedPayload}\r\n` +
      `--${boundary}--`;

    const createRes = await fetch(
      `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,modifiedTime,size`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );

    if (!createRes.ok) {
      const errText = await createRes.text();
      return Response.json(
        { error: `Drive upload failed: ${errText}` },
        { status: 502 }
      );
    }

    const created = await createRes.json();
    return Response.json({ ok: true, backup: created });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Upload error" },
      { status: 500 }
    );
  }
}
