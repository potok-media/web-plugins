#!/usr/bin/env bash
set -euo pipefail

readonly PLUGIN_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d)"
trap 'rm -rf -- "${TEST_ROOT}"' EXIT

readonly SOURCE_DIR="${TEST_ROOT}/source"
readonly WORK_DIR="${TEST_ROOT}/work"
readonly LEGACY_DIR="${WORK_DIR}/legacy/online-balancers"
readonly TEST_HOME="${WORK_DIR}/home"
readonly FAKE_BIN="${TEST_ROOT}/bin"
readonly DOCKER_LOG="${TEST_ROOT}/docker.log"

mkdir -p -- "${SOURCE_DIR}" "${WORK_DIR}" "${LEGACY_DIR}" "${FAKE_BIN}"
printf 'services: {}\n' > "${SOURCE_DIR}/docker-compose.yaml"
printf 'balancers: {}\n' > "${SOURCE_DIR}/cfg.example.yaml"
printf 'version-one\n' > "${SOURCE_DIR}/version.txt"
printf 'services: {}\n' > "${LEGACY_DIR}/docker-compose.yaml"
printf 'balancers:\n  kodik:\n    proxy:\n      enabled: true\n' > "${LEGACY_DIR}/cfg.yaml"
cp -- "${LEGACY_DIR}/cfg.yaml" "${TEST_ROOT}/legacy-cfg.yaml"

cat > "${FAKE_BIN}/git" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

if [ "${1:-}" = "clone" ]; then
  for argument in "$@"; do
    destination="${argument}"
  done
  mkdir -p -- "${destination}/online-balancers"
  cp -R -- "${FAKE_PLUGIN_SOURCE}/." "${destination}/online-balancers/"
  exit 0
fi

if [ "${1:-}" = "-C" ]; then
  exit 0
fi

exit 1
EOF

cat > "${FAKE_BIN}/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

if [ "${1:-}" = "info" ]; then
  exit 0
fi

printf '%s\n' "$*" >> "${FAKE_DOCKER_LOG}"
EOF

chmod +x "${FAKE_BIN}/git" "${FAKE_BIN}/docker"

run_installer() {
  (
    cd -- "$1"
    PATH="${FAKE_BIN}:${PATH}" \
      HOME="${TEST_HOME}" \
      FAKE_PLUGIN_SOURCE="${SOURCE_DIR}" \
      FAKE_DOCKER_LOG="${DOCKER_LOG}" \
      bash "${PLUGIN_ROOT}/install.sh"
  )
}

file_mode() {
  if stat -c '%a' "$1" >/dev/null 2>&1; then
    stat -c '%a' "$1"
  else
    stat -f '%Lp' "$1"
  fi
}

run_installer "${LEGACY_DIR}"

readonly INSTALLED_DIR="${TEST_HOME}/online-balancers"
test -f "${INSTALLED_DIR}/docker-compose.yaml"
test -f "${INSTALLED_DIR}/cfg.yaml"
cmp "${TEST_ROOT}/legacy-cfg.yaml" "${INSTALLED_DIR}/cfg.yaml"
test "$(file_mode "${INSTALLED_DIR}/cfg.yaml")" = "644"
test ! -e "${INSTALLED_DIR}/.git"
test "$(cat "${INSTALLED_DIR}/version.txt")" = "version-one"

printf 'balancers:\n  kodik:\n    proxy:\n      enabled: true\n' > "${INSTALLED_DIR}/cfg.yaml"
cp -- "${INSTALLED_DIR}/cfg.yaml" "${TEST_ROOT}/expected-cfg.yaml"
printf 'stale\n' > "${INSTALLED_DIR}/removed-in-update.txt"
printf 'version-two\n' > "${SOURCE_DIR}/version.txt"

run_installer "${INSTALLED_DIR}"

cmp "${TEST_ROOT}/expected-cfg.yaml" "${INSTALLED_DIR}/cfg.yaml"
test "$(file_mode "${INSTALLED_DIR}/cfg.yaml")" = "644"
test "$(cat "${INSTALLED_DIR}/version.txt")" = "version-two"
test ! -e "${INSTALLED_DIR}/removed-in-update.txt"
test ! -e "${INSTALLED_DIR}/online-balancers"
test ! -e "${INSTALLED_DIR}/.git"
test "$(wc -l < "${DOCKER_LOG}" | tr -d ' ')" = "4"

printf 'PASS install preserves cfg.yaml and updates only the plugin directory\n'
