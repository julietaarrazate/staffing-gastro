#!/usr/bin/env bash
# Puesta al día al arrancar una sesión (Julieta y Abril trabajan en el mismo
# repo desde cuentas distintas). Lo corre el hook SessionStart de
# .claude/settings.json; lo que imprime entra al contexto del agente.
# Regla completa: CLAUDE.md → «Dos cuentas, un repo».
# Nunca falla: si algo no responde, lo dice y sigue.

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}" || exit 0
REPO="julietaarrazate/staffing-gastro"

echo "## Puesta al día (CLAUDE.md → «Dos cuentas, un repo»)"
echo "Contale esto a quien te habla ANTES de tocar nada."

if ! timeout 20 git fetch -q origin main 2>/dev/null; then
  echo "(No pude traer main de GitHub: corré \`git fetch origin main\` a mano.)"
fi

echo
echo "### Últimos merges a main (quién lo pidió sale de la bitácora)"
git log origin/main --first-parent -10 --format='%h|%ad|%s' --date=format:'%d/%m %H:%M' 2>/dev/null |
while IFS='|' read -r sha fecha titulo; do
  entrada=$(git show --name-only --diff-filter=A --format= "$sha" -- 'docs/historial/*.md' 2>/dev/null | head -1)
  pedido=""
  if [ -n "$entrada" ]; then
    pedido=$(git show "$sha:$entrada" 2>/dev/null | grep -m1 -o '\*\*Pedido:\*\* *[^,.;«]*' | sed "s/\*\*Pedido:\*\* *//" | cut -c1-60)
  fi
  echo "- $fecha · $titulo${pedido:+ — pedido: $pedido}"
done

rama=$(git branch --show-current 2>/dev/null)
if [ -n "$rama" ] && [ "$rama" != "main" ]; then
  atras=$(git rev-list --count HEAD..origin/main 2>/dev/null)
  if [ "${atras:-0}" -gt 0 ]; then
    echo
    echo "### Esta rama ($rama) está $atras merges atrás de main"
    echo "Actualizala antes de trabajar: \`git merge origin/main\` (no rebase ni force-push)."
  fi
  if timeout 20 git fetch -q origin "$rama" 2>/dev/null; then
    nuevas=$(git rev-list --count HEAD..origin/"$rama" 2>/dev/null)
    if [ "${nuevas:-0}" -gt 0 ]; then
      echo
      echo "### Esta rama ($rama) tiene $nuevas subidas en GitHub que no tenés"
      echo "Puede ser la otra cuenta trabajando en el mismo PR: \`git pull --no-rebase origin $rama\` antes de tocar nada."
    fi
  fi
fi

echo
echo "### PRs abiertos"
if command -v gh >/dev/null 2>&1 &&
   prs=$(timeout 20 gh api "repos/$REPO/pulls?state=open&per_page=50" \
     --jq '.[] | "\(.number)\t\(.head.ref)\t\(.draft)\t\(.updated_at[0:10])\t\(.title)"' 2>/dev/null); then
  if [ -z "$prs" ]; then echo "- Ninguno."; fi
  while IFS=$'\t' read -r num ref draft upd titulo; do
    [ -z "$num" ] && continue
    cmp=$(timeout 10 gh api "repos/$REPO/compare/main...$ref" --jq '"\(.behind_by)"' 2>/dev/null || echo "?")
    estado=$([ "$draft" = "true" ] && echo "borrador" || echo "listo para revisión")
    echo "- #$num ($estado, tocado el $upd, $cmp merges atrás de main) · $titulo"
    ultima=$(timeout 10 gh api "repos/$REPO/commits/$ref" --jq '"\(.commit.committer.date)\t\(.commit.message | split("\n")[0])"' 2>/dev/null)
    if [ -n "$ultima" ]; then
      cuando=$(TZ=America/Argentina/Buenos_Aires date -d "${ultima%%$'\t'*}" '+%d/%m %H:%M' 2>/dev/null)
      echo "  - Última subida ($ref): ${cuando:-?} · $(echo "${ultima#*$'\t'}" | cut -c1-90)"
    fi
  done <<< "$prs"
else
  echo "(No pude leer los PRs con gh: mirá https://github.com/$REPO/pulls)"
fi

echo
echo "### Quién está en qué"
awk '/^## Quién está en qué/{f=1;next} /^## /{f=0} f' docs/STATUS.md 2>/dev/null | grep -E '^- ' || echo "- (Nada anotado en docs/STATUS.md.)"
exit 0
