import {
  type IpcChannel,
  type IpcEventChannel,
  type IpcEventPayload,
  type IpcParsedRequest,
  type IpcResponse,
  ipcContract,
  ipcEventContract,
  MorphError,
  type MorphErrorPayload,
} from "@morph/contracts";
import { BrowserWindow, ipcMain } from "electron";
import { isTrustedSender } from "./ipc-security.js";

type Handler<C extends IpcChannel> = (
  request: IpcParsedRequest<C>,
) => Promise<IpcResponse<C>> | IpcResponse<C>;

const trustedWebContents = new Set<number>();
export const trustWebContents = (id: number): void => void trustedWebContents.add(id);
export const untrustWebContents = (id: number): void => void trustedWebContents.delete(id);

const failure = (
  code: MorphErrorPayload["code"],
  message: string,
): { ok: false; error: MorphErrorPayload } => ({
  ok: false,
  error: { code, message, source: "desktop", retryable: false },
});

/** Registers one typed channel with sender + request + response validation. No generic bridge. */
export function handle<C extends IpcChannel>(channel: C, handler: Handler<C>): void {
  const contract = ipcContract[channel];
  ipcMain.handle(channel, async (event, raw: unknown) => {
    if (!isTrustedSender(event, trustedWebContents))
      return failure("ipc.invalid_sender", "Untrusted IPC sender");
    const request = contract.request.safeParse(raw);
    if (!request.success) return failure("ipc.invalid_payload", `Invalid payload for ${channel}`);
    try {
      const response = await handler(request.data as IpcParsedRequest<C>);
      return contract.response.parse(response);
    } catch (error) {
      if (error instanceof MorphError) return { ok: false, error: error.toPayload() };
      return failure("internal.unexpected", `Handler for ${channel} failed`);
    }
  });
}

/** Sends a validated event to every trusted window. */
export function broadcast<C extends IpcEventChannel>(
  channel: C,
  payload: IpcEventPayload<C>,
): void {
  const data = ipcEventContract[channel].parse(payload);
  for (const win of BrowserWindow.getAllWindows()) {
    if (trustedWebContents.has(win.webContents.id)) win.webContents.send(channel, data);
  }
}
