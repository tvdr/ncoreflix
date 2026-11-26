export const configFields = ['NCORE_COOKIE', 'NCORE_USER', 'NCORE_PASS', 'MDBLIST_API_KEY', 'TMDB_READ_TOKEN'];

export function normalizeConfig(input) {
  return Object.fromEntries(configFields.map(field => {
    const value = input?.[field];
    if (value == null) return [field, ''];
    if (typeof value !== 'string' || value.length > 8192 || /[\r\n\0]/.test(value)) {
      throw new Error(`A(z) ${field} mező egysoros érték lehet.`);
    }
    return [field, value.trim()];
  }));
}

export function ncoreCookie(config) {
  const { NCORE_COOKIE: cookie, NCORE_USER: user, NCORE_PASS: pass } = config;
  if (cookie) return cookie;
  if (Boolean(user) !== Boolean(pass)) {
    throw new Error('A nick és pass sütit együtt add meg, vagy használd a teljes Cookie fejlécet.');
  }
  return user && pass ? `nick=${user}; pass=${pass}` : '';
}
