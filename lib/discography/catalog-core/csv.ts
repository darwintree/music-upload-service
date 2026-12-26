/** Returns rows including the header. Preserve embedded line breaks and whitespace. */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  let closed = false
  for (let i = input.startsWith("\uFEFF") ? 1 : 0; i < input.length; i++) {
    const ch = input[i]
    if (quoted) {
      if (ch !== '"') field += ch
      else if (input[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (ch === "," || ch === "\r" || ch === "\n") {
      row.push(field)
      field = ""
      closed = false
      if (ch !== ",") {
        rows.push(row)
        row = []
        if (ch === "\r" && input[i + 1] === "\n") i++
      }
    } else if (closed || (ch === '"' && field)) {
      throw new SyntaxError(`Invalid CSV quoting at offset ${i}`)
    } else if (ch === '"') quoted = true
    else field += ch
  }
  if (quoted) throw new SyntaxError("Unclosed CSV field")
  if (row.length || field || closed) rows.push([...row, field])
  return rows
}

export function splitPipeList(value: string): string[] {
  return value.split("|").map(part => part.trim()).filter(Boolean)
}

export function joinPipeList(values: readonly string[]): string {
  return values.map(part => part.trim()).filter(Boolean).join(" | ")
}
