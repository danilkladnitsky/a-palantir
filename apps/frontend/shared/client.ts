export async function api<T = any>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch("/api" + path, init);
  if (response.status === 204) return null as T;
  const value = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(value.error ?? "Ошибка запроса"), {
      status: response.status,
    });
  return value;
}
export const clock = (ms: number) =>
  `${Math.floor(ms / 60000)
    .toString()
    .padStart(2, "0")}:${Math.floor((ms / 1000) % 60)
    .toString()
    .padStart(2, "0")}`;
export const date = (ms: number) => new Date(ms).toLocaleString("ru-RU");
