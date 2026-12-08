#!/usr/bin/env bash
set -euo pipefail

readonly PLUGIN_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_ROOT="$(mktemp -d)"
trap 'rm -rf -- "${TEST_ROOT}"' EXIT

readonly SOURCE_ROOT="${TEST_ROOT}/source"
readonly PROJECT_ROOT="${SOURCE_ROOT}/src/OnlineBalancers"

config_destination="$(awk '$1 == "COPY" && $2 == "cfg.yaml" { print $3 }' "${PLUGIN_ROOT}/Dockerfile")"
if [ -z "${config_destination}" ] || [[ "${config_destination}" = /* ]] || [[ "${config_destination}" = *..* ]]; then
  printf 'Invalid cfg.yaml destination in Dockerfile: %s\n' "${config_destination}" >&2
  exit 1
fi

mkdir -p -- "${SOURCE_ROOT}/plugin" "${PROJECT_ROOT}" "$(dirname -- "${SOURCE_ROOT}/${config_destination}")"
cp -R -- "${PLUGIN_ROOT}/plugin/." "${SOURCE_ROOT}/plugin/"
cp -R -- "${PLUGIN_ROOT}/src/OnlineBalancers/." "${PROJECT_ROOT}/"
rm -rf -- "${PROJECT_ROOT}/bin" "${PROJECT_ROOT}/obj"
cp -- "${PLUGIN_ROOT}/cfg.example.yaml" "${SOURCE_ROOT}/${config_destination}"

dotnet restore "${PROJECT_ROOT}/OnlineBalancers.csproj" \
  --nologo \
  --ignore-failed-sources \
  -p:NuGetAudit=false
dotnet publish "${PROJECT_ROOT}/OnlineBalancers.csproj" \
  --configuration Release \
  --no-restore \
  --output "${TEST_ROOT}/publish" \
  /p:UseAppHost=false

test -f "${TEST_ROOT}/publish/cfg.yaml"
printf 'PASS Docker build context publishes cfg.yaml\n'
