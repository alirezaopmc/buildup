import { z } from "zod";
import { BrowserControlOwnerSchema } from "./browser.js";

export function browserLeaseChannel(sessionId: string): string {
  return `buildup:browser:${sessionId}:lease`;
}

export const ViewerTicketResponseSchema = z.object({
  ticket: z.string().min(1),
  gatewayWsUrl: z.string().min(1),
  sessionId: z.string().uuid(),
  transport: z.enum(["websocket", "webrtc"]),
  controlOwner: BrowserControlOwnerSchema,
  leaseVersion: z.number().int().positive(),
  expiresAt: z.string().min(1),
});
export type ViewerTicketResponse = z.infer<typeof ViewerTicketResponseSchema>;

export const ViewerClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("request_frame") }),
  z.object({
    type: z.literal("mouse_click"),
    leaseVersion: z.number().int().positive(),
    x: z.number().finite().nonnegative(),
    y: z.number().finite().nonnegative(),
    button: z.enum(["left", "right", "middle"]).optional().default("left"),
  }),
  z.object({
    type: z.literal("mouse_scroll"),
    leaseVersion: z.number().int().positive(),
    deltaX: z.number().finite().optional().default(0),
    deltaY: z.number().finite().optional().default(300),
  }),
  z.object({
    type: z.literal("key_type"),
    leaseVersion: z.number().int().positive(),
    text: z.string().min(1).max(2000),
  }),
  z.object({
    type: z.literal("key_press"),
    leaseVersion: z.number().int().positive(),
    key: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal("navigate"),
    leaseVersion: z.number().int().positive(),
    url: z.string().min(1).max(2048),
  }),
]);
export type ViewerClientMessage = z.infer<typeof ViewerClientMessageSchema>;

export const ViewerServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("connected"),
    sessionId: z.string().uuid(),
    transport: z.enum(["websocket", "webrtc"]),
    controlOwner: BrowserControlOwnerSchema,
    leaseVersion: z.number().int().positive(),
    currentUrl: z.string().nullable(),
    pageTitle: z.string().nullable(),
  }),
  z.object({
    type: z.literal("frame"),
    sessionId: z.string().uuid(),
    mimeType: z.string().min(1),
    data: z.string().min(1),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    currentUrl: z.string().nullable(),
    pageTitle: z.string().nullable(),
    controlOwner: BrowserControlOwnerSchema,
    leaseVersion: z.number().int().positive(),
    timestamp: z.string().min(1),
  }),
  z.object({
    type: z.literal("lease_updated"),
    sessionId: z.string().uuid(),
    controlOwner: BrowserControlOwnerSchema,
    leaseVersion: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("input_ack"),
    action: z.string().min(1),
    ok: z.boolean(),
    leaseVersion: z.number().int().positive(),
    error: z.string().optional(),
  }),
  z.object({
    type: z.literal("error"),
    code: z.string().min(1),
    message: z.string().min(1),
  }),
  z.object({ type: z.literal("pong") }),
]);
export type ViewerServerMessage = z.infer<typeof ViewerServerMessageSchema>;
