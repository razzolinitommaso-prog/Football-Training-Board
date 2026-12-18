export const PLAYER_REQUEST_PENDING = "Richiesta giocatore da approvare";
export const PLAYER_REQUEST_APPROVED = "Richiesta giocatore approvata";
export const PLAYER_REQUEST_REJECTED = "Richiesta giocatore non approvata";
export const PLAYER_REQUEST_REVOKED = "Richiesta giocatore revocata";

export function isPlayerRequestNotification(type: string, title: string) {
  return type === "calendar" && [PLAYER_REQUEST_PENDING, PLAYER_REQUEST_APPROVED, PLAYER_REQUEST_REJECTED, PLAYER_REQUEST_REVOKED].includes(title);
}
