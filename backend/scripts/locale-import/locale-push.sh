#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  Taatom · Locale push
#  Interactive wrapper around import-locales.js: pick letter files, target
#  environment, push mode (validate / draft / live) and images, then see a
#  clean per-letter summary. Every run keeps its logs and reports.
#
#  Usage (from anywhere):
#    bash backend/scripts/locale-import/locale-push.sh
#
#  Optional flags pre-fill answers (anything not given is asked):
#    --letters A,C-E | ALL     --env local|prod|<path to env file>
#    --action validate|check|draft|live
#    --images with|without     --limit N (rows per letter, for a test run)
#    --created-by <ObjectId>   --yes (skip the final y/N; prod LIVE still asks)
#    --data-dir <dir>          (default: Tool/Godevs/locale/templates/v2)
# ─────────────────────────────────────────────────────────────────────────────
set -u

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
REPO_DIR="$(cd "$BACKEND_DIR/.." && pwd)"
IMPORTER="$SCRIPT_DIR/import-locales.js"
HELPER="$SCRIPT_DIR/push-helper.js"
DATA_DIR="${LOCALE_DATA_DIR:-$REPO_DIR/Tool/Godevs/locale/templates/v2}"
PREFS_FILE="$HOME/.taatom-locale-push"

# ── styling ──────────────────────────────────────────────────────────────────
if [ -t 1 ]; then
  B=$'\033[1m'; D=$'\033[2m'; R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'
  C=$'\033[36m'; M=$'\033[35m'; N=$'\033[0m'
else
  B=''; D=''; R=''; G=''; Y=''; C=''; M=''; N=''
fi
line()  { printf '%s\n' "${D}──────────────────────────────────────────────────────────────────${N}"; }
title() { echo; printf '%s\n' "${B}${C}$1${N}"; line; }
ok()    { printf '  %s✔%s %s\n' "$G" "$N" "$1"; }
warn()  { printf '  %s!%s %s\n' "$Y" "$N" "$1"; }
fail()  { printf '  %s✖%s %s\n' "$R" "$N" "$1"; }
die()   { echo; fail "$1"; echo; exit 1; }
upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }
fmt_time() { local s=$1; printf '%02d:%02d:%02d' $((s/3600)) $((s%3600/60)) $((s%60)); }
ask() { # ask "prompt" default → REPLY
  local p="$1" d="${2:-}"
  if [ -n "$d" ]; then printf '  %s %s[%s]%s: ' "$p" "$D" "$d" "$N"; else printf '  %s: ' "$p"; fi
  IFS= read -r REPLY || exit 1
  [ -z "$REPLY" ] && REPLY="$d"
  return 0
}

# ── flags ────────────────────────────────────────────────────────────────────
OPT_LETTERS=""; OPT_ENV=""; OPT_ACTION=""; OPT_IMAGES=""; OPT_LIMIT="-"; OPT_CREATED=""; OPT_YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --letters) OPT_LETTERS="${2:-}"; shift 2 ;;
    --env) OPT_ENV="${2:-}"; shift 2 ;;
    --action) OPT_ACTION="${2:-}"; shift 2 ;;
    --images) OPT_IMAGES="${2:-}"; shift 2 ;;
    --limit) OPT_LIMIT="${2:-}"; shift 2 ;;
    --created-by) OPT_CREATED="${2:-}"; shift 2 ;;
    --data-dir) DATA_DIR="${2:-}"; shift 2 ;;
    --yes|-y) OPT_YES=1; shift ;;
    -h|--help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "Unknown option: $1 (see --help)" ;;
  esac
done

# ── preflight ────────────────────────────────────────────────────────────────
clear 2>/dev/null || true
printf '%s\n' "${B}${M}"
echo "   ████████╗ █████╗  █████╗ ████████╗ ██████╗ ███╗   ███╗"
echo "   ╚══██╔══╝██╔══██╗██╔══██╗╚══██╔══╝██╔═══██╗████╗ ████║"
echo "      ██║   ███████║███████║   ██║   ██║   ██║██╔████╔██║"
echo "      ██║   ██╔══██║██╔══██║   ██║   ██║   ██║██║╚██╔╝██║"
echo "      ██║   ██║  ██║██║  ██║   ██║   ╚██████╔╝██║ ╚═╝ ██║"
echo "      ╚═╝   ╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝    ╚═════╝ ╚═╝     ╚═╝"
printf '%s\n' "${N}${B}                    Locale push · bulk import${N}"

command -v node >/dev/null 2>&1 || die "Node.js not found in PATH."
[ -f "$IMPORTER" ] || die "Importer not found: $IMPORTER"
[ -d "$DATA_DIR" ] || die "Data folder not found: $DATA_DIR"
[ -d "$BACKEND_DIR/node_modules" ] || die "backend/node_modules missing — run 'npm install' in backend/ first."
cd "$BACKEND_DIR" || die "Cannot cd to $BACKEND_DIR"

# ── step 1 · letter files ────────────────────────────────────────────────────
title "STEP 1/5 · Which letter files?"
printf '  %sScanning %s …%s\r' "$D" "${DATA_DIR#$REPO_DIR/}" "$N"
INV="$(node "$HELPER" inventory "$DATA_DIR" 2>/dev/null)" || die "Could not read letter files in $DATA_DIR"
[ -n "$INV" ] || die "No locale-import-<L>.csv files in $DATA_DIR"
AVAILABLE=""; T_ROWS=0; T_ANY=0; T_TWO=0
printf '  %s%-6s %8s %12s %12s %10s%s\n' "$B" "Letter" "Places" "≥1 photo" "2 photos" "No photo" "$N"
while read -r L ROWS ANY TWO; do
  AVAILABLE="$AVAILABLE $L"
  T_ROWS=$((T_ROWS+ROWS)); T_ANY=$((T_ANY+ANY)); T_TWO=$((T_TWO+TWO))
  printf '  %-6s %8s %12s %12s %10s\n' "$L" "$ROWS" "$ANY" "$TWO" "$((ROWS-ANY))"
done <<EOF
$INV
EOF
printf '  %s%-6s %8s %12s %12s %10s%s\n' "$B" "ALL" "$T_ROWS" "$T_ANY" "$T_TWO" "$((T_ROWS-T_ANY))" "$N"
echo
printf '  %sEnter letters like:  A   ·   A,B,C   ·   A-D   ·   A-D,S,U   ·   ALL%s\n' "$D" "$N"

inv_field() { # inv_field LETTER colIndex(2=rows,3=any,4=two)
  printf '%s\n' "$INV" | awk -v l="$1" -v c="$2" '$1==l{print $c}'
}
parse_letters() { # → SELECTED (space separated, ordered, unique) or returns 1
  local raw tok a b i ch out=""
  raw="$(upper "$1" | tr ',;' '  ')"
  [ -z "$(printf '%s' "$raw" | tr -d ' ')" ] && return 1
  if [ "$(printf '%s' "$raw" | tr -d ' ')" = "ALL" ] || [ "$(printf '%s' "$raw" | tr -d ' ')" = "*" ]; then
    SELECTED="$(printf '%s' "$AVAILABLE" | sed 's/^ //')"; return 0
  fi
  for tok in $raw; do
    if printf '%s' "$tok" | grep -Eq '^[A-Z]-[A-Z]$'; then
      a=$(printf '%d' "'${tok%-*}"); b=$(printf '%d' "'${tok#*-}")
      [ "$a" -le "$b" ] || { BAD="$tok"; return 1; }
      i=$a
      while [ "$i" -le "$b" ]; do
        ch=$(printf "\\$(printf '%03o' "$i")")
        case " $AVAILABLE " in *" $ch "*) out="$out $ch" ;; esac
        i=$((i+1))
      done
    elif printf '%s' "$tok" | grep -Eq '^[A-Z]$'; then
      case " $AVAILABLE " in *" $tok "*) out="$out $tok" ;; *) BAD="$tok (no file)"; return 1 ;; esac
    else
      BAD="$tok"; return 1
    fi
  done
  # order + dedupe
  SELECTED="$(printf '%s\n' $out | sort -u | tr '\n' ' ' | sed 's/ $//')"
  [ -n "$SELECTED" ]
}
SELECTED=""
while :; do
  if [ -n "$OPT_LETTERS" ]; then REPLY="$OPT_LETTERS"; OPT_LETTERS=""; else ask "Letters" ""; fi
  BAD=""
  if parse_letters "$REPLY"; then break; fi
  fail "Not valid: ${BAD:-$REPLY}. Available:$AVAILABLE"
done
SEL_ROWS=0; SEL_ANY=0
for L in $SELECTED; do
  SEL_ROWS=$((SEL_ROWS+$(inv_field "$L" 2))); SEL_ANY=$((SEL_ANY+$(inv_field "$L" 3)))
done
ok "Selected: ${B}$SELECTED${N}  ($SEL_ROWS places, $SEL_ANY with photos)"

# ── step 2 · environment ─────────────────────────────────────────────────────
title "STEP 2/5 · Which environment?"
echo "  1) Local / dev      backend/.env"
echo "  2) Production       backend/.env.prod"
echo "  3) Other env file   (enter a path)"
ENV_FILE=""; ENV_NAME=""
while [ -z "$ENV_FILE" ]; do
  if [ -n "$OPT_ENV" ]; then
    case "$OPT_ENV" in local|dev) REPLY=1 ;; prod|production) REPLY=2 ;; *) REPLY=3; CUSTOM_ENV="$OPT_ENV" ;; esac
    OPT_ENV=""
  else
    ask "Choose 1-3" "1"; CUSTOM_ENV=""
  fi
  case "$REPLY" in
    1) ENV_FILE="$BACKEND_DIR/.env"; ENV_NAME="LOCAL" ;;
    2) ENV_FILE="$BACKEND_DIR/.env.prod"; ENV_NAME="PROD" ;;
    3) [ -z "${CUSTOM_ENV:-}" ] && { ask "Env file path" ""; CUSTOM_ENV="$REPLY"; }
       case "$CUSTOM_ENV" in /*) ENV_FILE="$CUSTOM_ENV" ;; *) ENV_FILE="$BACKEND_DIR/$CUSTOM_ENV" ;; esac
       ENV_NAME="CUSTOM" ;;
    *) fail "Choose 1, 2 or 3." ;;
  esac
  if [ -n "$ENV_FILE" ] && [ ! -f "$ENV_FILE" ]; then fail "Not found: $ENV_FILE"; ENV_FILE=""; fi
done
TARGET="$(node "$HELPER" target "$ENV_FILE")"
DB_HOST="${TARGET%%|*}"; REST="${TARGET#*|}"; DB_NAME="${REST%%|*}"; BUCKET="${REST#*|}"
ok "$ENV_NAME → database ${B}$DB_NAME${N} on $DB_HOST · bucket ${B}$BUCKET${N}"

# ── step 3 · action ──────────────────────────────────────────────────────────
title "STEP 3/5 · What should happen?"
echo "  1) Validate only        check files & photos, no database   ${D}(safe)${N}"
echo "  2) Dry run + DB check   also look up duplicates in the DB   ${D}(read-only)${N}"
echo "  3) Push as DRAFT        create inactive — review in admin, then publish"
echo "  4) Push LIVE            create active — visible in the app immediately"
ACTION=""
while [ -z "$ACTION" ]; do
  if [ -n "$OPT_ACTION" ]; then
    case "$OPT_ACTION" in validate) REPLY=1 ;; check) REPLY=2 ;; draft) REPLY=3 ;; live) REPLY=4 ;; *) REPLY=x ;; esac
    OPT_ACTION=""
  else
    ask "Choose 1-4" "1"
  fi
  case "$REPLY" in
    1) ACTION=validate; ACTION_LABEL="Validate only (no DB)" ;;
    2) ACTION=check; ACTION_LABEL="Dry run + DB duplicate check" ;;
    3) ACTION=draft; ACTION_LABEL="Push as DRAFT (inactive)" ;;
    4) ACTION=live; ACTION_LABEL="Push LIVE (active)" ;;
    *) fail "Choose 1, 2, 3 or 4." ;;
  esac
done
APPLY=0; [ "$ACTION" = draft ] || [ "$ACTION" = live ] && APPLY=1
ok "$ACTION_LABEL"

# ── step 4 · images ──────────────────────────────────────────────────────────
title "STEP 4/5 · Images?"
echo "  1) With images     upload photos; places with no photo are skipped   ${D}(recommended)${N}"
echo "  2) Data only       no photos at all; every place is pushed without images"
IMAGES=""
while [ -z "$IMAGES" ]; do
  if [ -n "$OPT_IMAGES" ]; then
    case "$OPT_IMAGES" in with) REPLY=1 ;; without) REPLY=2 ;; *) REPLY=x ;; esac
    OPT_IMAGES=""
  else
    ask "Choose 1-2" "1"
  fi
  case "$REPLY" in
    1) IMAGES=with; IMAGES_LABEL="With images (skip places without photos)" ;;
    2) IMAGES=without; IMAGES_LABEL="Data only (no images)" ;;
    *) fail "Choose 1 or 2." ;;
  esac
done
ok "$IMAGES_LABEL"

# ── step 5 · extras ──────────────────────────────────────────────────────────
title "STEP 5/5 · Options"
SKIP_EXISTING=0
if [ "$ACTION" != validate ]; then
  ask "Skip places already in the database? (safe re-runs) Y/n" "Y"
  case "$(upper "$REPLY")" in N|NO) SKIP_EXISTING=0 ;; *) SKIP_EXISTING=1 ;; esac
  [ $SKIP_EXISTING = 1 ] && ok "Existing places are skipped (same name + country + city)" \
                         || warn "Existing places will be created AGAIN (duplicates)"
fi
LIMIT=0
if [ "$OPT_LIMIT" != "-" ]; then REPLY="$OPT_LIMIT"; else ask "Rows per letter (blank = all, e.g. 5 for a test)" ""; fi
case "$REPLY" in ''|0) LIMIT=0 ;; *[!0-9]*) warn "Not a number — using all rows"; LIMIT=0 ;; *) LIMIT=$REPLY ;; esac
[ $LIMIT -gt 0 ] && ok "Test run: first $LIMIT rows of each letter" || ok "All rows"

CREATED_BY="${CREATED_BY:-}"
if [ $APPLY = 1 ]; then
  SAVED=""; [ -f "$PREFS_FILE" ] && SAVED="$(sed -n 's/^CREATED_BY=//p' "$PREFS_FILE" | head -1)"
  DEF="${OPT_CREATED:-${CREATED_BY:-$SAVED}}"
  while :; do
    if [ -n "$OPT_CREATED" ]; then REPLY="$OPT_CREATED"; OPT_CREATED=""; else ask "SuperAdmin ObjectId (createdBy)" "$DEF"; fi
    if printf '%s' "$REPLY" | grep -Eq '^[0-9a-fA-F]{24}$'; then CREATED_BY="$REPLY"; break; fi
    fail "Needs a 24-character hex ObjectId."
  done
  printf 'CREATED_BY=%s\n' "$CREATED_BY" > "$PREFS_FILE"
  ok "createdBy $CREATED_BY ${D}(remembered for next time)${N}"
fi

# ── plan ─────────────────────────────────────────────────────────────────────
PLAN_ROWS=0
for L in $SELECTED; do
  r=$(inv_field "$L" 2); [ $LIMIT -gt 0 ] && [ "$r" -gt $LIMIT ] && r=$LIMIT
  PLAN_ROWS=$((PLAN_ROWS+r))
done
title "PLAN"
printf '  %-14s %s\n' "Letters" "$SELECTED"
printf '  %-14s %s\n' "Places" "$PLAN_ROWS$( [ $LIMIT -gt 0 ] && echo " (test: $LIMIT per letter)")"
if [ "$ENV_NAME" = PROD ]; then EC="$R$B"; else EC="$G$B"; fi
printf '  %-14s %s\n' "Environment" "${EC}$ENV_NAME${N}  ($DB_NAME @ $DB_HOST)"
printf '  %-14s %s\n' "Action" "$ACTION_LABEL"
printf '  %-14s %s\n' "Images" "$IMAGES_LABEL"
[ "$ACTION" != validate ] && printf '  %-14s %s\n' "Existing" "$([ $SKIP_EXISTING = 1 ] && echo skip || echo 'create again')"
[ $APPLY = 1 ] && printf '  %-14s %s\n' "createdBy" "$CREATED_BY"
line

if [ $APPLY = 1 ] && [ "$ENV_NAME" = PROD ]; then
  printf '  %s⚠  This writes to PRODUCTION%s%s\n' "$R$B" "$([ "$ACTION" = live ] && echo ' and places go LIVE in the app')" "$N"
  ask "Type PROD to continue" ""
  [ "$REPLY" = PROD ] || die "Cancelled — nothing was changed."
elif [ $OPT_YES = 0 ]; then
  ask "Start? y/N" "N"
  case "$(upper "$REPLY")" in Y|YES) ;; *) die "Cancelled — nothing was changed." ;; esac
fi

# ── run ──────────────────────────────────────────────────────────────────────
RUN_ID="$(date +%Y%m%d-%H%M%S)-$(printf '%s' "$ENV_NAME" | tr '[:upper:]' '[:lower:]')-$ACTION"
RUN_DIR="$DATA_DIR/push-logs/$RUN_ID"
mkdir -p "$RUN_DIR" || die "Cannot create $RUN_DIR"
{
  echo "run:          $RUN_ID"
  echo "letters:      $SELECTED"
  echo "environment:  $ENV_NAME ($DB_NAME @ $DB_HOST, bucket $BUCKET)"
  echo "action:       $ACTION_LABEL"
  echo "images:       $IMAGES_LABEL"
  echo "skipExisting: $SKIP_EXISTING   limit: $LIMIT   createdBy: ${CREATED_BY:--}"
} > "$RUN_DIR/plan.txt"

BASE_ARGS="--fold-meta --env $ENV_FILE --images-root $DATA_DIR"
[ "$IMAGES" = with ] && BASE_ARGS="$BASE_ARGS --skip-no-images" || BASE_ARGS="$BASE_ARGS --skip-images"
[ "$ACTION" = check ] && BASE_ARGS="$BASE_ARGS --check-db"
[ "$ACTION" != validate ] && [ $SKIP_EXISTING = 1 ] && BASE_ARGS="$BASE_ARGS --skip-existing"
[ $APPLY = 1 ] && BASE_ARGS="$BASE_ARGS --apply"
[ "$ACTION" = draft ] && BASE_ARGS="$BASE_ARGS --draft"
[ $LIMIT -gt 0 ] && BASE_ARGS="$BASE_ARGS --limit $LIMIT"

CHILD=""; INTERRUPTED=0
on_int() {
  INTERRUPTED=1
  [ -n "$CHILD" ] && kill "$CHILD" 2>/dev/null
  echo; warn "Interrupted — stopping after the current letter's partial work."
}
trap on_int INT TERM

title "RUNNING  ${D}(logs: ${RUN_DIR#$REPO_DIR/})${N}"
SUMMARY=""
G_OK=0; G_FAIL=0; G_SKIP=0; G_CREATED=0; G_UP=0; G_IMG=0; RUN_START=$(date +%s)
for L in $SELECTED; do
  [ $INTERRUPTED = 1 ] && { SUMMARY="$SUMMARY$L|-|-|-|-|-|-|not run\n"; continue; }
  CSV="$DATA_DIR/locale-import-$L.csv"
  LOG="$RUN_DIR/$L.log"; REP="$RUN_DIR/$L.json"
  TOTAL=$(inv_field "$L" 2); [ $LIMIT -gt 0 ] && [ "$TOTAL" -gt $LIMIT ] && TOTAL=$LIMIT
  START=$(date +%s)
  # shellcheck disable=SC2086
  if [ $APPLY = 1 ]; then
    CONFIRM_LOCALE_IMPORT=YES CREATED_BY="$CREATED_BY" node "$IMPORTER" --csv "$CSV" $BASE_ARGS --report "$REP" > "$LOG" 2>&1 &
  else
    node "$IMPORTER" --csv "$CSV" $BASE_ARGS --report "$REP" > "$LOG" 2>&1 &
  fi
  CHILD=$!
  while kill -0 "$CHILD" 2>/dev/null; do
    DONE=$(grep -cE '^\[(OK |FAIL|SKIP)\]' "$LOG" 2>/dev/null); DONE=${DONE:-0}
    NF=$(grep -c '^\[FAIL\]' "$LOG" 2>/dev/null); NS=$(grep -c '^\[SKIP\]' "$LOG" 2>/dev/null); NF=${NF:-0}; NS=${NS:-0}
    PCT=0; [ "$TOTAL" -gt 0 ] && PCT=$((DONE*100/TOTAL)); [ $PCT -gt 100 ] && PCT=100
    FILL=$((PCT/4)); BAR="$(printf '%*s' $FILL '' | tr ' ' '█')$(printf '%*s' $((25-FILL)) '' | tr ' ' '░')"
    ETA=""; EL=$(( $(date +%s) - START ))
    [ "$DONE" -gt 0 ] && [ "$DONE" -lt "$TOTAL" ] && ETA=" · eta $(fmt_time $(( EL*(TOTAL-DONE)/DONE )))"
    printf '\r  %s%s%s %s %3d%% %6d/%-6d ok %s%-6d%s skip %-5d fail %s%-4d%s %s%s   ' \
      "$B" "$L" "$N" "$BAR" "$PCT" "$DONE" "$TOTAL" "$G" $((DONE-NF-NS)) "$N" "$NS" "$R" "$NF" "$N" "$(fmt_time $EL)" "$ETA"
    sleep 1
  done
  wait "$CHILD" 2>/dev/null; CODE=$?; CHILD=""
  EL=$(( $(date +%s) - START ))
  printf '\r%*s\r' 110 ''
  if [ -f "$REP" ]; then
    read -r OKC FC SC CR UP IMG <<EOF
$(node "$HELPER" totals "$REP")
EOF
    node "$HELPER" failed "$REP" "$RUN_DIR/$L-issues.csv" >/dev/null 2>&1
    G_OK=$((G_OK+OKC)); G_FAIL=$((G_FAIL+FC)); G_SKIP=$((G_SKIP+SC)); G_CREATED=$((G_CREATED+CR)); G_UP=$((G_UP+UP)); G_IMG=$((G_IMG+IMG))
    if [ "$FC" -gt 0 ]; then ST="${Y}done with failures${N}"; else ST="${G}done${N}"; fi
    [ $APPLY = 1 ] && SHOWN_IMG=$UP || SHOWN_IMG=$IMG
    printf '  %s%s%s  %s  ok %s · skipped %s · failed %s · images %s · %s\n' "$B" "$L" "$N" "$ST" "$OKC" "$SC" "$FC" "$SHOWN_IMG" "$(fmt_time $EL)"
    SUMMARY="$SUMMARY$L|$TOTAL|$OKC|$CR|$SC|$FC|$SHOWN_IMG|$(fmt_time $EL)\n"
  else
    fail "$L  stopped (exit $CODE) — last lines of $L.log:"
    tail -4 "$LOG" | sed 's/^/      /'
    SUMMARY="$SUMMARY$L|$TOTAL|-|-|-|-|-|error\n"
    [ $INTERRUPTED = 0 ] && grep -qE 'MONGO_URL required|Refusing|CREATED_BY|Env file not found|ECONNREFUSED|ENOTFOUND|Authentication failed' "$LOG" \
      && { warn "Configuration/connection problem — stopping the remaining letters."; INTERRUPTED=1; }
  fi
done
trap - INT TERM

# ── summary ──────────────────────────────────────────────────────────────────
TOTAL_EL=$(( $(date +%s) - RUN_START ))
title "SUMMARY · $ENV_NAME · $ACTION_LABEL"
if [ $APPLY = 1 ]; then COLS="Created"; IMGCOL="Uploaded"; else COLS="Would add"; IMGCOL="Photos ok"; fi
printf '  %s%-6s %8s %10s %9s %8s %10s %10s%s\n' "$B" "Letter" "Rows" "$COLS" "Skipped" "Failed" "$IMGCOL" "Time" "$N"
printf "$SUMMARY" | while IFS='|' read -r L T O CR S F I E; do
  [ -z "$L" ] && continue
  if [ $APPLY = 1 ]; then V="$CR"; else V="$O"; fi
  FCOL=""; [ "$F" != "-" ] && [ "$F" != "0" ] && FCOL="$R"
  printf '  %-6s %8s %10s %9s %s%8s%s %10s %10s\n' "$L" "$T" "$V" "$S" "$FCOL" "$F" "$N" "$I" "$E"
done
line
if [ $APPLY = 1 ]; then GV=$G_CREATED; GI=$G_UP; else GV=$G_OK; GI=$G_IMG; fi
printf '  %s%-6s %8s %10s %9s %8s %10s %10s%s\n' "$B" "TOTAL" "$PLAN_ROWS" "$GV" "$G_SKIP" "$G_FAIL" "$GI" "$(fmt_time $TOTAL_EL)" "$N"
echo
{ echo; echo "result: rows $PLAN_ROWS · ok $G_OK · created $G_CREATED · skipped $G_SKIP · failed $G_FAIL · images $GI · $(fmt_time $TOTAL_EL)"; } >> "$RUN_DIR/plan.txt"

printf '  %sLogs & reports:%s %s\n' "$B" "$N" "$RUN_DIR"
ls "$RUN_DIR"/*-issues.csv >/dev/null 2>&1 && printf '  %sSkipped/failed rows:%s %s/<L>-issues.csv\n' "$B" "$N" "$RUN_DIR"
echo
case "$ACTION" in
  validate|check)
    [ $G_FAIL -eq 0 ] && ok "Looks good. Run again and choose 3 (draft) or 4 (live) to push." \
                      || warn "Fix the failed rows first (see the issues CSVs), then run again." ;;
  draft) ok "Drafts are inactive — review them in the admin panel, then publish." ;;
  live)  ok "Places are live in the app." ;;
esac
[ $APPLY = 1 ] && [ $G_FAIL -gt 0 ] && warn "Failed rows were not created. Re-run the same letters with 'skip existing' = Y to retry only those."
[ $INTERRUPTED = 1 ] && warn "Run was stopped early — re-run with 'skip existing' = Y to continue safely."
echo
[ $G_FAIL -eq 0 ] && [ $INTERRUPTED = 0 ]
