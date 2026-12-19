#!/usr/bin/env bash
set -euo pipefail

readonly REPOSITORY_URL="https://github.com/potok-media/web-plugins.git"
readonly PLUGIN_DIRECTORY="online-balancers"

if [ "$#" -eq 0 ]; then
  readonly BRANCH=main
elif [ "$#" -eq 2 ] && [ "$1" = "--branch" ] && [ -n "$2" ]; then
  readonly BRANCH="$2"
else
  echo "Использование: install.sh [--branch <ветка>]" >&2
  exit 2
fi

log() {
  printf '[online-balancers] %s\n' "$1"
}

install_docker() {
  if command -v docker >/dev/null 2>&1; then
    return
  fi

  case "$(uname -s)" in
    Linux)
      log "Docker не найден — устанавливаю Docker Engine официальным install-скриптом."
      local installer
      installer="$(mktemp)"
      curl -fsSL https://get.docker.com -o "${installer}"
      if [ "$(id -u)" -eq 0 ]; then
        sh "${installer}"
      else
        sudo sh "${installer}"
      fi
      rm -f -- "${installer}"
      ;;
    Darwin)
      if ! command -v brew >/dev/null 2>&1; then
        log "Для автоматической установки Docker Desktop на macOS нужен Homebrew: https://brew.sh"
        exit 1
      fi
      log "Docker не найден — устанавливаю Docker Desktop через Homebrew."
      brew install --cask docker
      open -a Docker
      ;;
    *)
      log "Автоустановка Docker для этой ОС не поддерживается: https://docs.docker.com/engine/install/"
      exit 1
      ;;
  esac
}

wait_for_docker() {
  log "Проверяю Docker daemon."
  for _ in $(seq 1 60); do
    if docker info >/dev/null 2>&1; then
      return
    fi
    sleep 2
  done
  log "Docker установлен, но daemon не запустился за 120 секунд. Запустите Docker и повторите команду."
  exit 1
}

resolve_project_directory() {
  PROJECT_DIR="${POTOK_ONLINE_BALANCERS_DIR:-${HOME}/${PLUGIN_DIRECTORY}}"
  if [[ "${PROJECT_DIR}" != /* ]]; then
    PROJECT_DIR="${PWD}/${PROJECT_DIR}"
  fi

  LEGACY_CONFIG_FILE=""
  LEGACY_ENV_FILE=""
  if [ ! -f "${PROJECT_DIR}/cfg.yaml" ]; then
    if [ "$(basename -- "${PWD}")" = "${PLUGIN_DIRECTORY}" ] \
      && [ -f "${PWD}/cfg.yaml" ] && [ -f "${PWD}/docker-compose.yaml" ]; then
      LEGACY_CONFIG_FILE="${PWD}/cfg.yaml"
    fi
  fi
  if [ ! -f "${PROJECT_DIR}/.env" ]; then
    if [ "$(basename -- "${PWD}")" = "${PLUGIN_DIRECTORY}" ] \
      && [ -f "${PWD}/.env" ] && [ -f "${PWD}/docker-compose.yaml" ]; then
      LEGACY_ENV_FILE="${PWD}/.env"
    fi
  fi
}

download_plugin() {
  DOWNLOAD_ROOT="$(mktemp -d)"
  trap 'rm -rf -- "${DOWNLOAD_ROOT}"' EXIT

  log "Скачиваю online-balancers из ветки ${BRANCH}."
  git clone --quiet --depth 1 --filter=blob:none --sparse --branch "${BRANCH}" "${REPOSITORY_URL}" "${DOWNLOAD_ROOT}/repository"
  REVISION="$(git -C "${DOWNLOAD_ROOT}/repository" rev-parse --short HEAD)"
  git -C "${DOWNLOAD_ROOT}/repository" sparse-checkout set "${PLUGIN_DIRECTORY}"
  DOWNLOADED_PLUGIN_DIR="${DOWNLOAD_ROOT}/repository/${PLUGIN_DIRECTORY}"

  if [ ! -f "${DOWNLOADED_PLUGIN_DIR}/docker-compose.yaml" ]; then
    log "Не удалось скачать файлы online-balancers."
    exit 1
  fi
}

install_plugin_files() {
  local project_parent project_name staging_dir backup_dir
  project_parent="$(dirname -- "${PROJECT_DIR}")"
  project_name="$(basename -- "${PROJECT_DIR}")"
  mkdir -p -- "${project_parent}"
  staging_dir="$(mktemp -d "${project_parent}/.${project_name}.new.XXXXXX")"
  backup_dir="$(mktemp -d "${project_parent}/.${project_name}.old.XXXXXX")"
  rmdir -- "${backup_dir}"

  cp -R -- "${DOWNLOADED_PLUGIN_DIR}/." "${staging_dir}/"

  if [ -f "${PROJECT_DIR}/cfg.yaml" ] || [ -n "${LEGACY_CONFIG_FILE}" ]; then
    cp -- "${LEGACY_CONFIG_FILE:-${PROJECT_DIR}/cfg.yaml}" "${staging_dir}/cfg.yaml"
    chmod 644 "${staging_dir}/cfg.yaml"
    if [ -n "${LEGACY_CONFIG_FILE}" ]; then
      log "Существующий cfg.yaml перенесён в ${PROJECT_DIR}."
    else
      log "Существующий cfg.yaml сохранён без изменений."
    fi
  else
    cp -- "${staging_dir}/cfg.example.yaml" "${staging_dir}/cfg.yaml"
    chmod 644 "${staging_dir}/cfg.yaml"
    log "Создан конфиг: ${PROJECT_DIR}/cfg.yaml"
  fi

  if [ -f "${PROJECT_DIR}/.env" ] || [ -n "${LEGACY_ENV_FILE}" ]; then
    cp -- "${LEGACY_ENV_FILE:-${PROJECT_DIR}/.env}" "${staging_dir}/.env"
    chmod 600 "${staging_dir}/.env"
  fi

  if [ -e "${PROJECT_DIR}" ]; then
    if [ "$(pwd -P)" = "$(cd -- "${PROJECT_DIR}" && pwd -P)" ]; then
      cd -- "${project_parent}"
    fi
    mv -- "${PROJECT_DIR}" "${backup_dir}"
  else
    backup_dir=""
  fi

  if ! mv -- "${staging_dir}" "${PROJECT_DIR}"; then
    if [ -n "${backup_dir}" ] && [ -e "${backup_dir}" ]; then
      mv -- "${backup_dir}" "${PROJECT_DIR}"
    fi
    exit 1
  fi

  if [ -n "${backup_dir}" ]; then
    rm -rf -- "${backup_dir}"
  fi
}

start_service() {
  log "Собираю и запускаю сервис из ${PROJECT_DIR}."
  docker compose --file "${PROJECT_DIR}/docker-compose.yaml" build --pull
  docker compose --file "${PROJECT_DIR}/docker-compose.yaml" up --detach --remove-orphans
  log "Готово: ${BRANCH} (${REVISION}). Конфиг: ${PROJECT_DIR}/cfg.yaml"
  log "URL плагина: http://localhost:8090/plugin"
}

install_docker
wait_for_docker
resolve_project_directory
download_plugin
install_plugin_files
start_service
