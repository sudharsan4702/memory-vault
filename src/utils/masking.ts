export function maskSensitiveValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '••••';
  const tail = trimmed.slice(-4);
  const head = trimmed.slice(0, -4).replace(/[A-Za-z0-9]/g, '•');
  return `${head}${tail}`;
}
