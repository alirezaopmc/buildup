import { type JWTPayload, jwtVerify } from "jose";

const ISSUER = "buildup-api";
const AUDIENCE = "buildup-browser-gateway";
const EXPECTED_TYPE = "browser_viewer_ticket";
const encoder = new TextEncoder();

export type ViewerTicketErrorCode = "INVALID_TICKET" | "SESSION_MISMATCH";

export class ViewerTicketError extends Error {
  constructor(
    public readonly code: ViewerTicketErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ViewerTicketError";
  }
}

export interface VerifiedViewerTicket {
  userId: string;
  sessionId: string;
}

export async function verifyViewerTicket(
  ticket: string,
  expectedSessionId: string,
  secret: string,
): Promise<VerifiedViewerTicket> {
  if (!ticket || !secret) {
    throw new ViewerTicketError("INVALID_TICKET", "Missing viewer ticket");
  }

  let payload: JWTPayload;
  try {
    const secretBytes = encoder.encode(secret);
    const verified = await jwtVerify(ticket, secretBytes, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ["HS256"],
    });
    payload = verified.payload;
  } catch {
    throw new ViewerTicketError(
      "INVALID_TICKET",
      "Viewer ticket verification failed",
    );
  }

  if (payload.typ !== EXPECTED_TYPE) {
    throw new ViewerTicketError("INVALID_TICKET", "Invalid viewer ticket type");
  }

  const userId = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const sessionId = typeof payload.sid === "string" ? payload.sid.trim() : "";
  if (!userId || !sessionId) {
    throw new ViewerTicketError(
      "INVALID_TICKET",
      "Viewer ticket missing required claims",
    );
  }

  if (!expectedSessionId || sessionId !== expectedSessionId) {
    throw new ViewerTicketError(
      "SESSION_MISMATCH",
      "Viewer ticket sessionId does not match requested session",
    );
  }

  return { userId, sessionId };
}
