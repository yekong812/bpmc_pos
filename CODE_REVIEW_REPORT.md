# Simple POS 개발 검증 보고서

검토 기준일은 2026년 12월 4일이다. 계획서 v2의 1–12절과 애플리케이션, API, 공용 모듈, Prisma 스키마·마이그레이션, 운영 스크립트, 배포 설정, 테스트를 대조했다. 검증은 임시 SQLite와 로컬 Chromium으로 실행했다. 이 작업 환경의 `.git` 디렉터리에는 저장소 메타데이터가 없어 시작 시점의 Git 변경 내역을 확인할 수 없었다.

## 1. 프로젝트 종합 평가

Next.js App Router가 4개 POS 화면과 REST Route Handler를 제공한다. 브라우저 요청은 세션 쿠키와 함께 서버에 도착하며 서버가 역할과 입력을 검증한 뒤 Prisma를 통해 단일 SQLite DB를 사용한다. UI는 Tailwind CSS와 공용 POS 셸을 사용한다. 메뉴 이미지는 별도의 파일 저장소에서 제공한다. 실제 입금 확인은 외부에서 담당자가 수행하고, POS에는 저장된 주문 금액과 담당자 확인 이력이 기록된다.

`User`는 세션, 주문, 결제 확인 및 감사 로그와 연결된다. `Order`는 품목 스냅샷을 보유하고 주문당 결제 확인은 최대 한 건이다. 메뉴 비활성화 후에도 주문 스냅샷은 유지된다. DB, 이미지, 계정 시드와 접속 출처는 각각 `DATABASE_URL`, `STORAGE_DIR`, 역할별 계정 변수, `APP_URL`로 설정한다. Docker Compose는 영속 볼륨을 사용한다.

기존 핵심 흐름은 구현돼 있었다. 이번 변경으로 주문 검증과 저장의 일관성, 금액 상한, History 조회 범위, 업로드 처리, 출처 검증 및 E2E 격리를 개선했다. 기존 데이터가 있는 초기 DB의 업그레이드, 배포 환경 및 일부 장애 시나리오는 후속 검증이 필요하다.

## 2. 계획서 요구사항 대조

| 계획서 요구사항 | 기존 상태 | 개선 후 상태 | 근거 |
|---|---|---|---|
| §1–2, §10 내부용 4개 화면, Next.js·TypeScript·Tailwind, SQLite·Prisma, REST·Zod, 수동 결제 서비스 | 구현 완료 | 구현 완료 | `app/(pos)`, `components/pos-shell.tsx`, `app/api`, `lib/payments/manual.ts`, `prisma/schema.prisma` |
| §2, §7 단일 서버와 공유 DB, 3초 폴링, UTC 저장·KST 조회, 정수 KRW | 부분 구현 | 구현 완료. 독립 브라우저 세션에서 5초 이내 갱신 확인 | `lib/dates.ts`, `lib/order-amounts.ts`, `orders/new/page.tsx`, `orders/current/page.tsx` |
| §3 메뉴명·설명·가격·판매 여부·정렬·등록·수정·논리 삭제 | 부분 구현. 가격 생략 시 400 | 구현 완료. 생성 기본값 0원 | `app/api/menus`, `app/(pos)/menus/page.tsx` |
| §3 이미지 선택, 실패 시 기존 이미지 유지, 기본 아이콘, 5MB와 실제 형식 검사 | 부분 구현. 파일 헤더만 검사 | 구현 완료. 디코딩·재인코딩과 깨진 이미지 대체 표시 | `app/api/uploads/route.ts`, `app/uploads/[filename]/route.ts`, `components/menu-image.tsx` |
| §3 장바구니, 검색, 수량·삭제, 주문자명·요청, 가격 재확인, 정수 합계와 접수 정보 | 부분 구현 | 구현 완료. UI는 예상 가격을 전송하며 계획서 예시처럼 값을 생략하는 API 호출은 서버 현재가로 처리 | `app/(pos)/orders/new/page.tsx`, `app/api/orders/route.ts`, `lib/validation.ts` |
| §3–4 결제 대기 목록·검색·확인, 무료 주문, 미결제 취소·재접수 | 구현 완료 | 구현 완료. 검색 및 현재 목록의 최대 100건 처리에는 추가 개선 필요 | `orders/new/page.tsx`, `app/api/orders`, `lib/orders.ts` |
| §3–4 제조 대기/제조 중, 오래된 순, 담당자 권한, 버전 검사, 완료·취소 종료 상태 | 구현 완료 | 구현 완료. 제조 역할 주문 API에서 결제 대기 주문을 제외 | `orders/current/page.tsx`, `app/api/orders`, `lib/orders.ts` |
| §3 History 완료/취소, 날짜·검색·결제 필터, 상세·집계·CSV | 잘못된 구현. 진행 중 주문이 목록과 CSV에 포함 | 구현 완료. 접수일 기준 KST 필터, 종료 상태 범위와 저장된 확인금액 집계 | `app/api/history/route.ts`, `app/(pos)/history/page.tsx`, `lib/csv.ts` |
| §4 관리자 결제 후 취소, 사유·감사 기록, 완료 주문 보호, 환불 메모 | 구현 완료 | 구현 완료. 환불 결과는 취소 기록의 운영 메모로 관리 | `lib/orders.ts`, `app/api/orders/[id]/cancel/route.ts`, `README.md` |
| §5 FK·UNIQUE·인덱스·스냅샷, 주문/결제 정합성, 마이그레이션 | 부분 구현 | 부분 구현. 빈 DB 반영 성공, 초기 마이그레이션만 적용된 주문 보유 DB의 승계 결함 확인 | `prisma/schema.prisma`, `prisma/migrations`, `app/api/orders/route.ts` |
| §6 세션·메뉴·이미지·주문·결제·제조·History·health API 계약 | 부분 구현 | 주요 경로 구현 완료. 중복 주문 키 같은 요청은 200, 다른 내용 또는 다른 계정은 409 | `app/api`, `lib/http.ts`, `e2e/pos-flow.spec.ts` |
| §6–7 역할·세션·CSRF·크기 제한·감사·민감정보·로그인 제한 | 부분 구현 | 부분 구현. 서버 검사 보강, 프로세스 단위 로그인 제한과 프록시 환경은 별도 검증 필요 | `lib/auth.ts`, `lib/http.ts`, `next.config.ts`, `app/api/auth` |
| §7 연결 오류·마지막 갱신·재조회 | 부분 구현 | 부분 구현. 단절·재연결 후 주기적 재조회 확인. 장시간 장애와 새로고침 후 미확정 접수 복구는 추가 검증 필요 | `orders/new/page.tsx`, `orders/current/page.tsx` |
| §7–9 Docker·백업·복구·재시작, 화면 규격·터치·접근성·품질 검사 | 부분 구현 | 부분 구현. 임시 DB 복구 및 Chromium 실측 항목은 아래 기록. 실제 태블릿·잠금 정책·대량 부하는 미검증 | `Dockerfile`, `compose.yaml`, `scripts`, `tests`, `e2e` |
| §1, §5, §11 자동 결제와 외부 입금 인프라 제외, 수동 결제 서비스 분리 | 구현 완료 | 구현 완료 | `lib/payments/manual.ts`, `prisma/schema.prisma` |
| §12 실행·연결·수동 결제·백업 문서, 검증 및 외부 배포 승인 | 구현 완료 | 구현 완료. 환경·테스트 사용법 갱신 | `README.md`, 이 보고서 |

## 3. 발견한 문제와 조치

| ID | 심각도 | 유형 및 위치 | 원인과 수정 | 검증 |
|---|---|---|---|---|
| POS-01 | High | 주문 금액 · `app/api/orders/route.ts` | 기존 검사는 JavaScript 정수 상한까지 허용했다. Prisma `Int`의 저장 상한과 음수·소수 검사를 추가했다. | 단위 경계값과 API 400 |
| POS-02 | High | 주문 원자성·중복 · `app/api/orders/route.ts` | 메뉴 검증·주문 저장이 분리됐다. 읽기, 스냅샷 및 감사 쓰기를 단일 트랜잭션으로 묶고 키 소유자를 검사했다. | 동시 제출 201/200, 같은 주문 ID. 동시 결제 200/409 |
| POS-03 | High | 이미지 공급망·검증 · `app/api/uploads/route.ts`, `package-lock.json` | 시그니처만 검사하던 업로드를 디코딩 후 제한된 크기의 WebP로 재인코딩한다. `sharp` 0.35.6 적용. | Chromium API에서 PNG 업로드 및 WebP 재검증. npm audit에서 sharp 항목 제외 |
| POS-04 | High | 초기 DB 승계 · `prisma/migrations/20261204003325_request_hash/migration.sql` | 기존 주문을 복사할 때 필수 해시가 누락된다. 적용된 마이그레이션의 체크섬과 데이터에 영향을 줄 수 있어 원본을 유지했다. | 메모리 SQLite에서 1건을 넣고 실행해 NOT NULL 실패와 원본 1건 보존 확인 |
| POS-05 | High | 이력 범위·매출 · `app/api/history/route.ts` | 공통 종료 상태 조건이 없었다. 완료/취소 조회, 실제 확인금액 합산, 일관된 읽기 및 결정적 정렬을 적용했다. | 미결제 주문 제외 및 완료 주문 매출 4,000원 확인 |
| POS-06 | High | 접근 통제·로그인 · `lib/http.ts`, `app/api/auth/login/route.ts`, `app/api/orders`, `prisma/seed.ts` | 변경 요청의 출처를 `APP_URL`로 고정하고 로그인 시도는 헤더 대신 계정 기준으로 계산한다. 제조 역할은 결제 대기 상세를 읽을 수 없다. 상이한 역할·비활성 계정이 시드 이름을 차지하면 시드가 실패한다. | 출처 거부 단위·API 테스트, 제조 결제 금지/필드 비노출 E2E. 반복 로그인 제한은 코드 검토 |
| POS-07 | Medium | UI와 네트워크 · `orders/new/page.tsx`, `history/page.tsx`, `components/menu-image.tsx` | HTTP LAN에서는 `crypto.randomUUID`를 쓸 수 없는 경우가 있다. `getRandomValues`로 키를 만들고 제출 잠금, 품목 삭제, 영수증 요약, 오래된 History 요청 취소, 이미지 대체 표시를 추가했다. | 주문 접수 브라우저 테스트. 실제 HTTP LAN 장비 및 키보드 전체 동선은 미검증 |
| POS-08 | Medium | 보안 헤더·로그 · `next.config.ts`, `lib/http.ts`, `lib/db.ts`, `scripts/backup.mjs` | API 캐시 방지 및 프레이밍·MIME 가드 추가. API 로그에 Prisma 오류 전문을 남기지 않고 백업 SQL 경로는 매개변수로 묶었다. | 빌드와 백업 통합 테스트 |
| POS-09 | Medium | 테스트 데이터 격리 · `scripts/prepare-e2e.ts`, `playwright.config.ts` | 공유 파일 경로와 기존 서버 재사용 옵션을 제거했다. 실행마다 임시 DB와 이미지 저장소를 사용한다. | 새 마이그레이션·시드 후 로컬 Chromium 실행 |
| POS-10 | Low | 메뉴 기본값 · `app/api/menus/route.ts` | 메뉴 생성 API에서 가격을 생략할 수 없었다. 생성에 0원 기본값을 적용했다. | 스키마 및 경로 검토 |

## 4. 보안 검증

OWASP Top 10의 접근 통제, 설정, 공급망, 암호화, 인젝션, 인증, 무결성, 로깅과 예외 처리 항목으로 코드를 검토했다. SSR/React 텍스트 렌더링, Prisma 조건식과 매개변수 쿼리, 세션 쿠키 속성, 역할별 변경 API, Zod와 요청 크기 제한, 식별자 기반 업로드 경로, CSV 수식 중화, CORS 허용 헤더 부재를 확인했다. 이 검토에는 로컬 동작 검증과 정적 검토가 포함된다. [OWASP Top 10](https://owasp.org/projects/top-ten)

- npm audit에서 높은 심각도 항목이 5개에서 4개로 줄었다. 남은 항목은 Prisma CLI 의존성 체인의 `prisma`, `@prisma/config`, `deepmerge-ts`, `effect`에 대한 리포트 항목이다. 감사 도구의 수정안은 Prisma 7로의 메이저 변경을 요구한다. 런타임 의존성 범위 감사에도 해당 결과가 보고됐다. [deepmerge-ts 권고](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) · [Effect 권고](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
- 계정별 제한은 재시작 시 초기화되며 사용자명 분산 요청을 전체 차단하지 않는다. 공유 역할의 매장 내부 주문 읽기는 현재 정책을 따른다. 이미지 파일은 공개 정적 응답으로 제공되며 관리 계정만 업로드할 수 있다. 운영 보안 경계와 접근 로그는 배포 환경에서 검증해야 한다.
- 프레임 차단을 위한 제한적 CSP를 적용했다. HTTPS/Tailscale, 역방향 프록시 헤더, 비밀정보 저장 및 개인정보 보존은 실제 환경 미검증이다. 브라우저의 변경 요청 출처는 `APP_URL`과 정확히 일치해야 한다.

## 5. 데이터베이스 및 마이그레이션

스키마, 기존 마이그레이션, 운영 데이터는 이 작업에서 변경하지 않았다. 기존 제약을 재사용했고 주문 헤더·품목·감사 기록, 결제 확인·주문 상태·감사 기록을 각각 원자적으로 처리한다. 메뉴 비활성화는 주문 당시 가격과 품목명을 바꾸지 않는다. 별도 주문별 UNIQUE와 결제 레코드 UNIQUE를 유지한다.

빈 SQLite DB에서 두 마이그레이션이 적용됐다. 첫 마이그레이션까지만 적용된 DB에 주문 데이터가 있다면 기존 `requestHash` 마이그레이션에서 중단된다. 해당 상태의 사본에서 주문·품목의 기존 값으로 해시 백필과 FK 검증을 포함한 호환 경로를 마련해야 한다. 이미 두 마이그레이션을 적용한 DB의 체크섬은 보존해야 한다. 설치 DB의 실제 버전은 확인하지 않았다.

## 6. 실행 결과

| 명령 | 결과 |
|---|---|
| `npm ls --depth=0` | 성공. 설치 트리에 기존 선택 의존성 2개가 extraneous로 표시 |
| Docker 빌더의 `npm ci` | 성공. ESLint 10에 대해 기존 Next ESLint 플러그인 3개가 peer 경고 |
| `npm run lint`, `npm run typecheck` | 성공 |
| `RUST_LOG=info npm test` | 성공 10, 실패 0. 단위 8, 임시 SQLite 통합 2. 결제·상태 전이와 암호화 백업/복구 검증 |
| `RUST_LOG=info npm run test:e2e` | 성공 5, 실패 0. 주문/수동 입금/제조/History, 무료 주문, 동시 주문과 결제, 이미지 업로드·화면 너비, 두 세션의 5초 내 주문 동기화와 연결 복구 |
| `npm run build` | 성공. Next.js 16.5.0 Turbopack 및 타입 검사 |
| `prisma validate`, 임시 DB에서 `prisma migrate deploy` | 스키마 유효, 빈 DB에 마이그레이션 2개 성공 |
| 주문 데이터가 있는 초기 DB의 2차 SQL 적용 | 재현 검사 성공. SQL 자체는 `requestHash` NOT NULL 오류로 실패 |
| `npm audit`, `npm audit --omit=dev` | 감사 실행 성공, 보안 기준 미통과. Prisma CLI 관련 높은 심각도 4건 |
| 임시 환경값으로 `docker compose config --quiet` | 성공 |
| `docker build --target runner --secret id=build_ca,src=… .` | 성공. 최초 실행의 Prisma 다운로드 인증서 체인 오류는 로컬 신뢰 CA로 해결 |
| `docker run --rm --network none` 격리 기동 및 내부 `GET /api/health` | 성공. 운영 볼륨 및 공개 포트 없이 200 응답 확인 |

일반 테스트와 E2E는 15개가 통과했다. 이 환경에서는 `RUST_LOG=info` 없이 Prisma 스키마 엔진이 상세 메시지 없이 종료됐다. 진단 로그를 활성화한 재실행에서 기존 테스트의 검증 조건을 유지한 채 통과했다. 브라우저는 768×1024에서 유료 흐름을 실행하고, 1366×768와 1024×768에서 4개 화면의 수평 넘침을 검사했다. 실제 터치 장비, 별도 물리 기기의 네트워크 지연, 장애 중 브라우저 새로고침, 컨테이너 재시작 후 영속 볼륨, 독립 부하 시험은 미실행이다.

## 7. 변경 파일

| 종류 | 파일 | 목적 |
|---|---|---|
| 추가 | `lib/order-amounts.ts` | 스냅샷 합계 검증과 저장 정수 상한 |
| 추가 | `components/menu-image.tsx` | 누락 또는 실패한 이미지의 공용 대체 표시 |
| 추가 | `CODE_REVIEW_REPORT.md` | 계획서 대조와 검증 결과 |
| 수정 | `app/api/orders/route.ts`, `app/api/orders/[id]/route.ts` | 주문 트랜잭션 및 권한 범위 |
| 수정 | `app/api/menus/route.ts`, `app/api/uploads/route.ts` | 가격 기본값 및 이미지 정규화 |
| 수정 | `app/api/history/route.ts`, `app/(pos)/history/page.tsx` | 종료 주문, 매출 및 화면 조회 경쟁 처리 |
| 수정 | `app/(pos)/orders/new/page.tsx`, `app/(pos)/menus/page.tsx` | 접수·장바구니·이미지 오류 처리 |
| 수정 | `app/api/auth/login/route.ts`, `lib/http.ts`, `lib/db.ts`, `lib/validation.ts`, `prisma/seed.ts`, `next.config.ts` | 권한 및 자격 증명, 출처, 로그, 입력, 응답 헤더 |
| 수정 | `scripts/backup.mjs` | SQLite 백업 SQL 매개변수화 |
| 수정 | `package.json`, `package-lock.json` | 이미지 라이브러리 보안 업데이트와 E2E 진입 명령 |
| 수정 | `scripts/prepare-e2e.ts`, `playwright.config.ts`, `e2e/pos-flow.spec.ts`, `tests/validation.test.ts` | 테스트 격리 및 회귀 검증 |
| 수정 | `README.md`, `Dockerfile`, `.dockerignore`, `.gitignore` | 환경·테스트 문서, 빌드 CA 전달, 로컬 설정과 키 파일 제외 |
| 삭제 | 없음 | |

## 8. 미해결 사항

- 첫 마이그레이션 상태의 주문이 있는 설치는 POS-04 복구 전략과 데이터 사본 검증이 필요하다. 이미 적용된 마이그레이션을 편집하는 방식은 기존 배포 이력과 충돌할 수 있다.
- Prisma 감사 잔여 항목은 메이저 버전 전환의 SQLite 드라이버, CLI 및 배포 영향을 함께 평가해야 한다. 사용자명 분산 요청 제한, 세션 정리, 장기 이력과 활성 주문 100건 초과 상황, 이미지 파일 보존·정리 정책도 운영 규모에 맞춰 결정해야 한다.
- 주문 단계별 업무 상태는 계획서를 따른다. 실제 환불의 증빙 위치, 계정 생성·회수·비밀번호 교체 절차, 데이터 보존 기간, 프록시 주소는 운영자 결정이 필요하다. 새 비밀번호는 bcrypt 입력 한계인 UTF-8 72바이트 이하로 등록한다.
- 추후 카카오뱅크 연동은 공식 거래 데이터 접근 자격과 개인정보 조건이 확인된 뒤 평가한다. 현재 `lib/payments/manual.ts`의 금액·상태·감사 트랜잭션이 재사용 후보다. 자동 확인 출처와 외부 거래 키의 UNIQUE, 거래 발생/수신 시각, 애매한 입금 수동 검토, 원장 대조를 별도 확장으로 설계할 수 있다. 기존 주문 금액 스냅샷과 수동 확인 기록은 보존해야 한다.

## 9. 운영 가능 여부

**일부 개선 후 운영 가능.** 격리 환경에서 주문, 수동 결제, 제조, History, 백업/복구 및 브라우저 검증을 통과했다. 운영 전에는 대상 DB의 마이그레이션 상태, Prisma 공급망 잔여 위험, 실제 Compose 영속 볼륨 및 사설망 접속 구성을 확인해야 한다. 기존 주문이 있고 첫 마이그레이션만 적용된 DB는 호환 경로를 사본에서 검증한 뒤 전환해야 한다. Git 커밋, 푸시, 운영 서비스 배포는 수행하지 않았다.
