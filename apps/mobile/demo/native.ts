/** Stand-ins for the phone's GPS, files and key store. */
export const syncGeofences = async () => true;
export const currentPosition = async () => ({ lat: -41.21, lng: 174.9, accuracyM: 12 });
export const readLocal = <T>(_name: string, fallback: T) => fallback;
export const writeLocal = () => undefined;
export const getItemAsync = async () => null;
export const setItemAsync = async () => undefined;
export const deleteItemAsync = async () => undefined;
