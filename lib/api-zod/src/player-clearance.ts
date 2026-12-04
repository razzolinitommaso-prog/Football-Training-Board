export const CLEARANCE_TRANSFER_STATUS = "clearance_transfer";
export const clearanceToday = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(new Date());
const validDate=(value:unknown):value is string=>typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
export function proposedClearanceExpiry(start:string) {
  if(!validDate(start))return "";
  const date=new Date(start);date.setUTCDate(date.getUTCDate()+14);return date.toISOString().slice(0,10);
}
export function clearanceDateError(start:unknown,expiry:unknown):string|null {
  if(!validDate(start))return "Indica una data di inizio nullaosta valida.";
  if(!validDate(expiry))return "Indica una scadenza nullaosta valida.";
  return expiry<start ? "La scadenza non può precedere l’inizio del nullaosta." : null;
}
