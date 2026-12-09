/** Resolve the whole selection before a provider can receive a post. */
export class PublicationSelectionError extends Error {}

type Destination = { status?: string | null; platform?: string | null; provider?: string | null };
export const uniquePublicationIds = (ids: string[]) => [...new Set(ids)];

export function verifyPublicationDestinations<T extends Destination>(accounts: T[]): T[] {
  if (!accounts.length) throw new PublicationSelectionError('Selecciona al menos una cuenta.');
  if (accounts.some((account) => account.status !== 'connected')) {
    throw new PublicationSelectionError('Una cuenta ya no está conectada. Reconéctala o retírala y vuelve a revisar los destinos. No se envió nada.');
  }
  if (accounts.some((account) => !['upload_post', 'zernio'].includes(String(account.provider)))) {
    throw new PublicationSelectionError('Un destino no tiene una ruta de publicación válida. No se envió nada.');
  }
  const routeA = accounts.filter((account) => account.provider === 'upload_post');
  if (new Set(routeA.map((account) => account.platform)).size !== routeA.length) {
    throw new PublicationSelectionError('La Ruta A solo admite una cuenta por red en cada envío. No se envió nada.');
  }
  return accounts;
}
