export function buildJsonPath(segments) {
  let path = "$";
  for (const segment of segments) {
    if (typeof segment === "number") {
      path += `[${segment}]`;
    } else {
      const key = String(segment);
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) {
        path += `.${key}`;
      } else {
        path += `[${JSON.stringify(key)}]`;
      }
    }
  }
  return path;
}
