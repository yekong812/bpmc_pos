# Simple POS

노트북과 태블릿에서 사용하는 단일 매장용 POS입니다. 메뉴 관리, 주문 접수, 현재 주문, 주문 History를 제공합니다. 모든 유료 결제는 담당자가 외부 은행 앱에서 확인한 뒤 POS에서 **수동 확인**합니다. 은행 API, 알림 수집, 자동 매칭, 카드 결제는 구현하지 않았습니다.

## 기술 구성

- Next.js App Router, TypeScript, Tailwind CSS
- Prisma ORM, SQLite (단일 서버와 영속 볼륨)
- REST Route Handlers와 Zod 입력 검증
- bcrypt 비밀번호 해시, 데이터베이스 저장 세션, HttpOnly/SameSite 쿠키, 서버 역할 검사
- 결제 확인은 [lib/payments/manual.ts](./lib/payments/manual.ts)의 독립 서비스에서 DB 트랜잭션으로 처리
- 로컬 시각은 `Asia/Seoul`, 저장 시각은 UTC, 금액은 정수 KRW

## 로컬 실행

Node.js 22 LTS와 npm이 필요합니다.

```bash
npm ci
cp .env.example .env
```

`.env`의 `ADMIN_USERNAME`과 `ADMIN_PASSWORD`를 변경합니다. 비밀번호는 12자 이상, UTF-8 기준 72바이트 이하로 설정하고 예시 값을 운영에 사용하지 마세요. 필요하면 `ORDER_STAFF_USERNAME`/`ORDER_STAFF_PASSWORD`, `PRODUCTION_STAFF_USERNAME`/`PRODUCTION_STAFF_PASSWORD`도 설정합니다. 이 값이 있는 계정은 최초 관리자 시드 단계에서 생성됩니다. 비밀번호는 계정별로 다르게 사용하세요.

```bash
npm run db:deploy
npm run db:seed
npm run dev -- --hostname 0.0.0.0
```

브라우저에서 `http://localhost:4000`을 엽니다. 태블릿 등 같은 사설망 기기에서는 서버의 LAN 주소와 `:4000`을 사용합니다. 이때 `.env`의 `APP_URL`도 접속 주소에 맞춥니다. `APP_URL`이 `https://`이면 로그인 쿠키에 `Secure`가 적용됩니다. 변경 요청의 출처는 `APP_URL` 또는 `APP_ADDITIONAL_ORIGIN`에 설정한 주소와 일치해야 합니다. 로컬과 Tailscale을 함께 쓰려면 `APP_URL`은 로컬 주소로 두고, `APP_ADDITIONAL_ORIGIN`에 태블릿에서 여는 Tailscale HTTPS 주소를 입력한 뒤 개발 서버를 재시작합니다. 인터넷에 직접 공개하지 마세요. 외부 접근은 HTTPS 리버스 프록시 또는 Tailscale 같은 인증된 사설 네트워크를 권장합니다.

SQLite DB는 `storage/pos.db`, 메뉴 이미지는 `storage/uploads/`에 저장됩니다. 두 경로는 Git에서 제외됩니다. 이미지는 JPEG/PNG/WebP만 허용하며 파일 크기는 5MB 이하입니다.

## 로그인 계정과 역할

| 역할 | 권한 |
|---|---|
| 관리자 | 주문/메뉴 관리, 결제 확인, 제조 처리, 결제 확인된 주문 취소와 감사 사유 기록 |
| 주문 담당 | 메뉴 관리, 주문 접수·미결제 취소·제조 중 요청사항·진동벨 번호 수정, 외부 은행 앱에서 직접 확인한 결제 수동 처리 |
| 주문 사용자 (`USER`) | 주문 접수만 가능. `USER_USERNAME` / `USER_PASSWORD`로 계정을 설정 |
| 제조 담당 | 결제 확인된 현재 주문의 제조 완료 및 History 조회. 결제 변경 불가 |

계정이 활성화되어 있고 세션이 만료되지 않은 경우에만 API를 사용할 수 있습니다. 계정 생성은 `.env`에 선택 역할 사용자명/비밀번호를 지정한 뒤 `npm run db:seed`를 실행합니다. 시드는 기존 계정의 비밀번호나 역할을 덮어쓰지 않습니다.

## 주문 및 수동 결제 절차

1. `/orders/new`에서 판매 메뉴와 수량을 선택하고 주문자명과 진동벨 번호를 입력합니다. 요청사항은 필요한 경우 입력합니다.
2. 서버가 판매 여부와 최신 가격을 확인하고 주문 합계 및 메뉴명·가격 스냅샷을 저장합니다. 가격이 바뀌면 최신 가격으로 갱신하고 다시 확인하도록 주문을 중단합니다.
3. 유료 주문은 결제 대기로 표시됩니다. 담당자는 별도 은행 앱에서 입금 내역을 직접 확인하고 결제 확인을 누릅니다. 확인자·시각·서버 주문 금액·선택 메모가 기록되고 주문은 제조 중으로 전환됩니다.
4. 0원 주문은 결제 기록 없이 무료 상태로 제조 중에 바로 등록됩니다.
5. 제조 담당자는 `/orders/current`에서 제조 완료를 처리합니다. 관리자와 주문 담당자는 제조 중에 요청사항과 진동벨 번호를 수정할 수 있습니다. 완료 주문은 History로 이동합니다.
6. 결제 확인된 주문 취소는 관리자만 가능하며 사유를 남깁니다. 취소는 환불을 의미하지 않으며, 실제 환불 처리 결과를 취소 사유/메모에 별도로 기록합니다.

`수동 확인`은 담당자가 외부 앱에서 확인한 기록이며 은행 거래 원장을 증명하지 않습니다. 네트워크 오류 시 서버 응답 전에는 성공으로 표시하지 않습니다. 결제 대기 및 현재 주문 목록은 3초 간격으로 갱신합니다.

## Docker Compose 배포

Docker Engine과 Docker Compose 플러그인이 필요합니다.

```bash
cp .env.example .env
```

`.env`에 고유한 관리자 아이디와 12자 이상 비밀번호를 설정하고, 선택적으로 주문/제조 담당 계정을 설정합니다. Docker 기본 주소를 사용할 때는 `.env`의 `APP_URL`을 `http://localhost:3000`으로 설정합니다. 다음 명령은 SQLite 마이그레이션과 계정 시드를 실행한 뒤 앱을 시작합니다.

```bash
docker compose up --build -d
docker compose ps
curl http://localhost:3000/api/health
```

`pos-storage` 영속 볼륨에 DB와 업로드 이미지가 함께 저장되고, `pos-backups` 볼륨에 암호화 백업 파일이 저장됩니다. 컨테이너를 재생성해도 named volume은 유지됩니다. 접속 주소는 기본 `http://localhost:3000`이며 다른 포트는 `.env`의 `PORT`로 바꿉니다. LAN 또는 HTTPS 리버스 프록시/Tailscale 설정은 위 로컬 실행 지침을 따릅니다.

마이그레이션은 `migrate` 서비스가 앱보다 먼저 실행합니다. 새 버전을 배포할 때는 `docker compose up --build -d`를 사용하고, 백업 후 상태를 확인하세요.

내부 인증기관이 발급한 인증서를 사용하는 빌드 네트워크에서는 Docker BuildKit 비밀 마운트로 CA를 전달할 수 있습니다.

```bash
docker build --secret id=build_ca,src=/path/to/trusted-ca.pem .
```

## Windows 운영 PC에 Docker Hub 이미지 배포

아래 명령은 Intel/AMD Windows PC용 Linux 이미지를 빌드해 `kkkyyybbb/bpmc_pos`에 게시합니다. 사내 CA를 사용하는 빌드 PC에서는 각 빌드 명령에 위의 `--secret id=build_ca,src=...` 옵션을 추가합니다.

```bash
docker login
docker buildx build --platform linux/amd64 --target runner -t kkkyyybbb/bpmc_pos:1.0.0 --push .
docker buildx build --platform linux/amd64 --target builder -t kkkyyybbb/bpmc_pos:1.0.0-migrate --push .
```

Windows에서 Docker Desktop을 WSL 2 기반 Linux 컨테이너 모드로 시작하고 Tailscale을 기존 tailnet에 연결합니다. MagicDNS와 HTTPS를 활성화한 후 PowerShell에서 `tailscale serve --bg --https=4000 http://127.0.0.1:4000`을 실행합니다.

운영 폴더에 `compose.prod.yaml`과 다음 내용의 `.env`를 둡니다. `APP_URL`에는 `tailscale serve status`에 표시되는 HTTPS 주소를 넣습니다.

```dotenv
POS_IMAGE_REPO=kkkyyybbb/bpmc_pos
POS_IMAGE_TAG=1.0.0
APP_URL=https://bpmc-pos.example-tailnet.ts.net:4000
```

Windows 운영 폴더에서 `docker login`과 `docker compose -f compose.prod.yaml pull`을 실행합니다. 기존 데이터를 가져오는 첫 배포에서는 암호화 백업 파일을 운영 폴더의 `backups\initial.posbackup`으로 복사하고, 앱을 시작하기 전에 아래 명령으로 복원합니다.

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

복원이 성공한 뒤 앱을 시작합니다. 마이그레이션이 완료되면 앱이 시작되고, 복원된 기존 계정으로 로그인할 수 있습니다.

```powershell
docker compose -f compose.prod.yaml up -d --wait
docker compose -f compose.prod.yaml ps -a
Invoke-RestMethod http://127.0.0.1:4000/api/health
```

다른 기기에서 Tailscale HTTPS 주소로 로그인하고 주문 이력과 메뉴 이미지를 확인합니다. 업데이트할 때는 운영 데이터를 백업한 뒤 `POS_IMAGE_TAG`를 변경하고 `pull`과 `up -d --wait`를 실행합니다. 운영 폴더의 Compose 프로젝트와 볼륨을 계속 사용하세요.

### Windows 운영 데이터 백업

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

## 암호화 백업 및 복구

백업에는 SQLite `VACUUM INTO` 일관 스냅샷과 업로드 이미지가 포함됩니다. 모든 파일은 AES-256-GCM으로 각각 암호화되고 인증 태그로 무결성을 검증합니다. 백업 키는 POS 서버의 `.env`나 백업 볼륨에 저장하지 말고 비밀번호 관리자 등 별도 오프라인 안전한 위치에 보관하세요.

한 번만 32바이트 키를 생성해 비밀번호 관리자에 보관합니다. 백업과 복구 시 터미널에서 키를 입력하므로 명령 이력에 평문 키를 남기지 않습니다.

```bash
node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64") + "\n")'
```

Docker 백업:

```bash
read -r -s -p '백업 키: ' BACKUP_ENCRYPTION_KEY; echo
export BACKUP_ENCRYPTION_KEY
docker compose exec -e BACKUP_ENCRYPTION_KEY app node scripts/backup.mjs
unset BACKUP_ENCRYPTION_KEY
```

명령 출력에 표시된 `/app/backups/simple-pos-....posbackup` 파일을 호스트에 복사해 별도 저장 매체에도 보관합니다.

```bash
mkdir -p ./backups
docker compose cp app:/app/backups/simple-pos-YYYYMMDDTHHmmssZ.posbackup ./backups/
```

복구는 앱을 중지한 상태에서 실행합니다. 백업을 먼저 컨테이너 백업 볼륨에 복사하고, 키를 일회성 프로세스 환경변수로 전달합니다.

```bash
docker compose cp ./backups/simple-pos-YYYYMMDDTHHmmssZ.posbackup app:/app/backups/restore.posbackup
docker compose stop app
read -r -s -p '백업 키: ' BACKUP_ENCRYPTION_KEY; echo
export BACKUP_ENCRYPTION_KEY
docker compose run --rm --no-deps -e BACKUP_ENCRYPTION_KEY app node scripts/restore.mjs /app/backups/restore.posbackup
unset BACKUP_ENCRYPTION_KEY
docker compose up -d app
curl http://localhost:3000/api/health
```

복구 스크립트는 모든 인증 태그와 SQLite `integrity_check`를 검증한 다음에만 DB를 교체합니다. 백업의 이미지 파일도 복원하며 기존 업로드 이미지는 남겨 둡니다. 운영 데이터 보존 정책에 맞춰 백업 주기와 보관 기간을 정하고, 정기적으로 별도 환경에서 복구를 시험하세요.

로컬 실행 시에는 터미널에서 백업 키를 입력한 뒤 `node --env-file=.env scripts/backup.mjs` 또는 `node --env-file=.env scripts/restore.mjs 경로.posbackup`을 실행합니다. 복구 전 앱 프로세스를 반드시 중지합니다.

## API 개요

| API | 설명 |
|---|---|
| `GET/POST /api/menus` | 메뉴 조회/생성 |
| `PATCH/DELETE /api/menus/:id` | 메뉴 수정/논리 비활성화 |
| `POST /api/uploads` | 제한된 형식/크기의 이미지 업로드 |
| `POST /api/orders` | 서버 가격 재검증, 스냅샷·합계 재계산, idempotency 적용 주문 등록 |
| `GET /api/orders?status=&date=&q=` | 주문 목록 |
| `GET /api/orders/:id` | 주문 상세 |
| `POST /api/orders/:id/confirm-payment` | 권한·버전 검증 후 수동 결제 확인 |
| `PATCH /api/orders/:id` | 제조 중 주문의 요청사항·진동벨 번호 수정 및 버전 검증 |
| `POST /api/orders/:id/complete`, `/cancel` | 버전 검증 상태 전이 |
| `GET /api/history?from=&to=&q=&paymentStatus=` | 주문 History 및 완료 주문 집계 |
| `GET /api/history?...&format=xlsx` | 조회 조건에 맞는 완료·취소 주문을 Excel로 다운로드 |
| `GET /api/history?...&format=csv` | 기존 CSV 다운로드 API |
| `GET /api/health` | DB 연결 상태 |
| `POST /api/auth/login`, `/logout`; `GET /api/auth/me` | 세션 로그인/로그아웃/현재 사용자 |

입력 오류 `400`, 미인증 `401`, 권한 없음 `403`, 미존재 `404`, 상태/버전 충돌 `409`, 요청 과다 `413`을 사용합니다. 보호된 변경 요청은 동일 출처만 허용합니다.

## 검사와 테스트

```bash
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

단위 테스트는 입력·시간대·CSV 규칙을 확인하고, 통합 테스트는 임시 SQLite DB에서 결제 트랜잭션·중복 방지·권한/상태 충돌을 검증합니다. E2E 실행마다 임시 디렉터리에 전용 SQLite DB와 이미지 저장소를 만들고, 마이그레이션을 적용한 뒤 테스트합니다. E2E는 768×1024 태블릿 화면에서 가격 변경 재확인, 수동 확인, 역할 권한, 제조 완료와 History를 확인합니다.

## 주요 구조

```text
app/                 화면과 Route Handlers
components/          공통 POS UI
lib/                 인증, DB, 주문/상태/입력 로직
lib/payments/         독립 수동 결제 확인 서비스
prisma/               SQLite 스키마와 마이그레이션
tests/                단위 및 SQLite 통합 테스트
e2e/                  Playwright 브라우저 테스트
scripts/              E2E DB 준비, 백업 및 복구
storage/              DB와 이미지 (영속/미추적)
```

자동 입금 이벤트, webhook, 은행 API, 매칭 테이블, MacroDroid 또는 금융정보 수집 코드는 포함하지 않습니다.
