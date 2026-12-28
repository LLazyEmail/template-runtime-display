import pathlib, re, sys

# Rewrite bot-written changesets (.changeset/renovate-pr-N.md) that older
# versions of this script committed in a form CI or Changesets rejects:
#   - a comma instead of a colon ("pkg", patch)  -> invalid YAML, breaks changeset version
#   - double quotes around the package name      -> fails prettier (singleQuote: true)
#   - a blank line at the end of the file         -> fails prettier
# Only the frontmatter separator/quotes and trailing blank lines change; the
# summary text is kept as is. Prints "changed <file>" for each rewritten file.
package = sys.argv[1]
front = re.compile(r'^(["\']?)' + re.escape(package) + r'\1\s*[:,]\s*(patch|minor|major)\s*$')

for name in sys.argv[2:]:
    path = pathlib.Path(name)
    if not re.fullmatch(r'renovate-pr-\d+\.md', path.name) or not path.is_file():
        continue
    original = path.read_text()
    lines = original.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    if len(lines) < 3 or lines[0].strip() != "---":
        continue
    try:
        end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
    except StopIteration:
        continue
    out = list(lines)
    for i in range(1, end):
        m = front.match(lines[i].strip())
        if m:
            out[i] = f"'{package}': {m.group(2)}"
    while len(out) > end + 1 and out[-1].strip() == "":
        out.pop()
    new = "\n".join(out) + "\n"
    if new != original:
        path.write_text(new)
        print(f"changed {name}")
