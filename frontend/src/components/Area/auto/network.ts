/** What the browser says about the connection. Safari says nothing. */
interface Network {
  type?: string;
  saveData?: boolean;
}
const network = () => (navigator as { connection?: Network }).connection;

/** I asked the device to use little data. */
export const savesData = () => network()?.saveData === true;

/** Surely not a mobile connection. Without a word about it, it may be one. */
export const isFixed = () =>
  ["wifi", "ethernet"].includes(network()?.type ?? "");
