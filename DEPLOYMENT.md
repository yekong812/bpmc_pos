# BPMC POS Windows 배포

## 1. 개발 PC에서 이미지 게시

아래 명령은 Intel/AMD Windows PC용 Linux 이미지를 빌드해 `kkkyyybbb/bpmc_pos`에 게시합니다. 사내 CA를 사용하는 빌드 PC에서는 각 빌드 명령에 `--secret id=build_ca,src=/usr/local/share/ca-certificates/company-root-ca.crt` 옵션을 추가합니다.

```bash
docker login
docker buildx build --platform linux/amd64 --target runner -t kkkyyybbb/bpmc_pos:1.0.0 --push .
docker buildx build --platform linux/amd64 --target builder -t kkkyyybbb/bpmc_pos:1.0.0-migrate --push .
```

## 2. Windows에 Docker Desktop과 Tailscale 설치

Windows에서 Docker Desktop을 WSL 2 기반 Linux 컨테이너 모드로 시작하고 Tailscale을 기존 tailnet에 연결합니다. MagicDNS와 HTTPS를 활성화한 후 PowerShell에서 `tailscale serve --bg --https=4000 http://127.0.0.1:4000`을 실행합니다.

## 3. 배포 파일 복사와 이미지 받기

예를 들어 `C:\bpmc_pos`에 다음 파일을 둡니다.

```text
C:\bpmc_pos\
  compose.prod.yaml
  .env
  backups\
    initial.posbackup
```

운영 폴더에 `compose.prod.yaml`과 다음 내용의 `.env`를 둡니다. `APP_URL`에는 `tailscale serve status`에 표시되는 HTTPS 주소를 넣습니다.

```dotenv
POS_IMAGE_REPO=kkkyyybbb/bpmc_pos
POS_IMAGE_TAG=1.0.0
APP_URL=https://bpmc-pos.example-tailnet.ts.net:4000
```

PowerShell에서 배포 폴더로 이동하고 Docker Hub 저장소 읽기 권한이 있는 계정으로 로그인합니다. Compose가 앱 이미지와 마이그레이션 이미지를 함께 받습니다.

```powershell
cd C:\bpmc_pos
docker login
docker compose -f compose.prod.yaml pull
```

## 4. 초기 DB와 메뉴 이미지 복원

기존 데이터를 가져오는 첫 배포에서는 개발 PC의 `backups/bpmc-pos-initial-20261211T065529Z.posbackup`을 Windows 배포 폴더의 `backups\initial.posbackup`으로 복사합니다.

복원키는 백업 파일을 암호화할 때 사용한 **32바이트 비밀키의 Base64 문자열**입니다. 이 초기 백업의 키는 백업을 만든 개발 PC의 `/tmp/bpmc-pos-deploy.dLM5jexh/backup-key.txt`에 저장되어 있습니다. 임시 파일이 정리되기 전에 키를 비밀번호 관리자에 옮겨 두고, Windows에서 아래 명령이 키를 물으면 그 값을 입력합니다. 백업 파일과 키는 따로 보관합니다.

기존 백업을 복원하려면 그 파일을 만들 때 사용한 키가 필요합니다. 임시 키 파일을 잃어버렸다면 원본 DB와 업로드 이미지가 있는 PC에서 새 키로 백업을 다시 만듭니다. 새 백업용 키 생성과 백업 방법은 [백업 및 복구 절차](README.md#암호화-백업-및-복구)를 참고하세요.

앱을 처음 시작하기 전에 아래 명령으로 복원합니다.

```powershell
$backupKey = Read-Host '백업 키' -AsSecureString
$env:BACKUP_ENCRYPTION_KEY = [pscredential]::new('backup', $backupKey).GetNetworkCredential().Password
try {
    docker compose -f compose.prod.yaml run --rm --no-deps -e BACKUP_ENCRYPTION_KEY app node scripts/restore.mjs /app/backups/initial.posbackup
    if ($LASTEXITCODE -ne 0) { throw 'POS 복원 실패' }
} finally {
    Remove-Item Env:BACKUP_ENCRYPTION_KEY
    Remove-Variable backupKey
}
```

## 5. 서비스 시작과 확인

복원이 성공한 뒤 앱을 시작합니다. 마이그레이션이 완료되면 앱이 시작되고, 복원된 기존 계정으로 로그인할 수 있습니다.

```powershell
docker compose -f compose.prod.yaml up -d --wait
docker compose -f compose.prod.yaml ps -a
Invoke-RestMethod http://127.0.0.1:4000/api/health
```

다른 기기에서 Tailscale HTTPS 주소로 로그인하고 주문 이력과 메뉴 이미지를 확인합니다. 업데이트할 때는 운영 데이터를 백업한 뒤 `POS_IMAGE_TAG`를 변경하고 `pull`과 `up -d --wait`를 실행합니다. 운영 폴더의 Compose 프로젝트와 볼륨을 계속 사용하세요.

## POS 계정과 환경변수

운영 `.env`에는 이미지 경로, 버전, 접속 주소를 넣습니다. 개발 PC의 계정용 `.env`는 `.dockerignore`에 의해 빌드에서 제외됩니다. 기존 계정의 사용자명과 비밀번호 해시는 SQLite DB에 저장되어 있으므로, 초기 백업을 복원한 뒤 기존 POS 아이디와 비밀번호로 로그인합니다. 기존 계정을 옮기는 배포에는 계정용 `.env`가 필요하지 않습니다.

백업 없이 빈 DB로 시작할 경우에만 아래처럼 계정을 생성합니다. 우선 `docker compose -f compose.prod.yaml up -d --wait`로 마이그레이션을 완료합니다. 배포 폴더에 `.env.accounts`를 만들고 관리자 아이디와 실제 비밀번호를 입력합니다. 비밀번호는 12자 이상이어야 합니다.

```dotenv
ADMIN_USERNAME=admin
ADMIN_PASSWORD='여기를 실제 관리자 비밀번호로 바꾸세요'
```

필요하면 `ORDER_STAFF_USERNAME/PASSWORD`, `PRODUCTION_STAFF_USERNAME/PASSWORD`, `USER_USERNAME/PASSWORD`에 해당하는 변수 쌍도 같은 파일에 설정할 수 있습니다. 시드는 기존 계정의 비밀번호를 변경하지 않습니다.

```powershell
docker compose -f compose.prod.yaml run --rm --no-deps --env-from-file .env.accounts migrate npm run db:seed
```

관리자 로그인을 확인한 뒤 계정 파일을 Windows 배포 폴더에서 삭제합니다. POS 로그인 비밀번호와 초기 백업 복원키는 각각 비밀번호 관리자에 보관합니다.

## 운영 데이터 백업과 복구

운영 DB와 업로드 이미지는 `pos-storage` 볼륨에 유지됩니다. 암호화 백업은 컨테이너의 `/app/backups`에 쓰면 배포 폴더의 `backups`에 바로 저장됩니다. 컨테이너를 삭제하거나 Docker Desktop 데이터를 초기화해도 Windows 폴더의 백업 파일은 남습니다. 아래 명령으로 백업을 만든 뒤 디스크 고장에 대비해 별도 저장소에도 복사하세요.

```powershell
$backupKey = Read-Host '백업 키' -AsSecureString
$env:BACKUP_ENCRYPTION_KEY = [pscredential]::new('backup', $backupKey).GetNetworkCredential().Password
try {
    docker compose -f compose.prod.yaml exec -T -e BACKUP_ENCRYPTION_KEY app node scripts/backup.mjs
    if ($LASTEXITCODE -ne 0) { throw 'POS 백업 실패' }
} finally {
    Remove-Item Env:BACKUP_ENCRYPTION_KEY
    Remove-Variable backupKey
}
```

복원할 때는 대상 파일을 `backups\initial.posbackup`으로 준비하고, 실행 중인 앱이 있으면 `docker compose -f compose.prod.yaml stop app`으로 중지한 뒤 위 복원 명령을 실행합니다.
