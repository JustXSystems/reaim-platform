let nextId = 1;

export function resetIds(value = 1) {
  nextId = value;
}

export function peekNextId() {
  return nextId;
}

export function nextEntityId() {
  return `e${nextId++}`;
}

export function rememberIds(ids: string[]) {
  const max = ids.reduce((current, id) => {
    const value = Number(id.replace(/^e/, ""));
    return Number.isFinite(value) ? Math.max(current, value) : current;
  }, 0);
  nextId = max + 1;
}

export function rememberStudioIds(options: Array<{ ents: Array<{ id: string }> }>, versions: Array<{ doc: { ents: Array<{ id: string }> } }> = []) {
  rememberIds([...options, ...versions.map((version) => version.doc)].flatMap((doc) => doc.ents.map((entity) => entity.id)));
}
