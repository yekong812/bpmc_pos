# Simple POS — 통합 개발 계획서 v2 (수동 결제 MVP)

## 1. 목표 및 범위
노트북과 태블릿에서 브라우저로 사용하는 소규모 내부용 POS. 메뉴는 메뉴 관리, 주문 접수, 현재 주문, 주문 History 네 개만 제공한다. 주문 담당자가 카카오뱅크 앱 등에서 직접 입금을 확인하고 POS에서 결제 완료 처리한다. 은행 연동 없이 모든 기능을 사용할 수 있어야 한다.
- MVP 제외: 카카오뱅크 API, 오픈뱅킹, MacroDroid, 알림 수집, webhook, mock 입금 이벤트, 자동 매칭, 카드결제, 자동 환불, 재고, 세금계산서.
- 추후 자동 입금 확인을 추가할 수 있도록 결제 로직을 독립 서비스로 분리한다. 미래 기능을 미리 구현하지 않는다.

## 2. 기술 구성 (제안)
- Next.js App Router + TypeScript + Tailwind CSS, Node.js LTS, Prisma + SQLite(단일 서버, 영속 볼륨). 다중 서버 운영 시 PostgreSQL 검토.
- REST API(Route Handlers), Zod 검증, 3초 polling으로 주문/결제 갱신. 서버 한 대의 DB를 모든 기기가 공유한다.
- Docker Compose, 이미지 영속 저장소, DB 일관성 있는 온라인 백업 및 복구. 한국 시간 표시(Asia/Seoul), DB UTC, 금액 정수 KRW.
- 관리자/주문 담당/제조 담당 역할, 세션 인증 및 서버 권한 검사. LAN 또는 HTTPS/Tailscale 접근. 은행 계정이나 별도 금융 서비스 연결 불필요.

## 3. 화면 및 기능
### /menus 메뉴 관리
- 메뉴명 필수, 설명 선택, 가격 기본 0원(음수 금지), 이미지 선택, 판매 여부, 정렬 순서.
- 등록/수정/비활성화. 기존 주문의 메뉴명/가격 스냅샷 유지. 판매 중지 메뉴는 주문 선택 불가.
- 이미지 없으면 기본 아이콘. JPEG/PNG/WebP 최대 5MB, 실제 형식 검증 및 랜덤 파일명. 업로드 실패 시 기존 이미지 유지.

### /orders/new 주문 접수
- 좌측 메뉴 카드 및 검색, 우측 장바구니(좁은 화면에서는 하단 또는 별도 패널). 수량 +/- 및 제거, 주문자명 필수, 요청사항 선택, 총액 자동 계산.
- 서버가 활성 메뉴와 현재 가격을 검증하고 총액을 재계산한다. 주문 등록 시 중복 제출 방지 키 사용. 가격이 바뀌었으면 재확인 요청.
- 주문 등록 후 주문번호, 주문자, 주문 품목, 결제금액과 결제 대기 상태 표시.
- 화면 내 결제 대기 목록 제공: 다른 기기에서 접수한 주문도 확인 가능. 주문자명/번호 검색, 주문 상세 및 수동 결제 완료 버튼.
- 담당자가 외부 은행 앱에서 직접 입금 여부를 확인한 후 결제 완료 버튼을 누른다. 확인 팝업에 주문번호, 주문자명, 금액 표시. 선택 입력으로 실제 입금자명과 확인 메모 기록 가능.
- 결제 완료 후 제조 대기로 전환. 미결제 주문은 제조 목록에 표시하지 않는다. 0원 주문은 무료 처리하여 즉시 제조 대기로 전환.
- 결제 대기 주문 취소 가능. 품목 수정이 필요하면 기존 미결제 주문 취소 후 재접수(초기 단순화 정책).

### /orders/current 현재 주문
- 제조 대기/제조 중 두 영역, 주문번호, 주문자명, 품목별 수량, 요청사항, 접수 시간, 결제 확인 여부.
- 제조 시작/제조 완료 버튼. 신규 주문 자동 갱신, 오래된 순 정렬. 완료 주문은 현재 목록에서 사라지고 History에 표시된다.
- 동시 조작은 버전 검사로 충돌 방지. 제조 담당자는 결제 변경 불가.

### /history 주문 History
- 완료/취소 주문, 날짜(기본 오늘), 주문자명/번호 검색, 결제 상태 필터, 상세 보기.
- 완료 주문수, 판매 수량, 완료 주문의 결제 확인 금액 집계. 취소 주문 제외, 무료 주문 금액 0원. 집계 기준을 UI에 명시한다.
- 결제 확인자/확인시각 및 제조 완료 시각 표시. CSV 다운로드 선택 기능(수식 주입 방지).
- 별도 결제 메뉴를 만들지 않는다. 결제 대기 목록은 주문 접수 메뉴 내부에 유지한다.

## 4. 주문 및 수동 결제 상태 설계
- 주문 상태: WAITING_PAYMENT → QUEUED → PREPARING → COMPLETED. CANCELLED는 별도 종료 상태.
- 결제 상태: PENDING, MANUALLY_CONFIRMED, FREE. 주문 상태와 별도로 관리한다.
- 유료 주문 등록: WAITING_PAYMENT + PENDING.
- 수동 결제 확인: WAITING_PAYMENT + PENDING에서만 가능. 확인 기록 생성 및 QUEUED + MANUALLY_CONFIRMED 전환을 단일 DB 트랜잭션에서 처리한다.
- 무료 주문 등록: QUEUED + FREE, 결제 확인 버튼 불필요.
- 제조 시작/완료는 허용된 직전 상태에서만 가능. 취소된 주문은 재활성화하지 않는다.
- 결제 확인 중복 요청은 기존 결과를 반환하거나 충돌 응답으로 처리하며 결제 기록을 중복 생성하지 않는다. 주문별 결제 확인 기록 UNIQUE 제약 적용.
- 결제 후 취소/오확인은 관리자만 처리하며 사유와 감사 이력을 남긴다. MVP에서는 결제 확인을 직접 되돌리지 않고 관리자 취소 및 재접수로 정정한다. 실제 환불 필요 여부와 수동 환불 처리 결과는 별도 메모로 기록한다. 취소 자체는 환불을 의미하지 않는다. 완료 주문의 직접 수정은 금지한다.
- 수동 결제 확인은 담당자의 확인 기록이지 은행 거래 원장 증명이 아니다. UI에 '수동 확인'으로 표시한다.

## 5. 데이터 모델
| 테이블 | 주요 컬럼 |
|---|---|
| users | id, username(unique), password_hash, role, active |
| menus | id, name, description, price(default 0), image_path, active, sort_order, created_at, updated_at |
| orders | id, order_no(unique), customer_name, note, total_amount, status, payment_status, version, created_by, idempotency_key(unique), created_at, completed_at, cancelled_at |
| order_items | id, order_id, menu_id, menu_name_snapshot, unit_price, quantity, subtotal |
| payment_confirmations | id, order_id(unique), method(MANUAL), confirmed_amount, payer_name(nullable), note(nullable), confirmed_by, confirmed_at |
| audit_logs | id, actor_id, action, entity_id, reason, created_at |

외래키 및 상태/날짜 검색 인덱스 설정. 수량은 양의 정수, 금액은 음이 아닌 정수. 합계 오버플로 방지. 무료 주문은 결제 기록 없이 FREE 상태로 구분한다. 결제 테이블은 추후 자동 확인 출처와 외부 거래 식별자를 추가할 수 있도록 마이그레이션 가능하게 설계한다. 현재 deposit_events, devices, payment_matches 테이블은 생성하지 않는다.

## 6. API 계약
- GET/POST /api/menus, PATCH/DELETE /api/menus/:id (논리 삭제)
- POST /api/orders, GET /api/orders?status=&date=&q=, GET /api/orders/:id
- POST /api/orders/:id/confirm-payment (version, payerName?, note?)
- POST /api/orders/:id/start, /complete, /cancel (version, reason 필요 시)
- GET /api/history?from=&to=&q=&paymentStatus=, GET /api/health
- 인증 로그인/로그아웃/현재 사용자 API 및 이미지 업로드 API.

주문 등록 예시:
```json
{"items":[{"menuId":"menu-001","quantity":2}],"customerName":"테스트","note":"얼음 적게","idempotencyKey":"unique-client-request-id"}
```
수동 결제 확인 예시:
```json
{"version":1,"payerName":"테스트","note":"계좌 입금 직접 확인"}
```
서버가 저장된 주문금액을 확인금액으로 사용하고 세션에서 확인자를 가져온다. 클라이언트가 임의 금액/확인자/상태를 지정할 수 없다. HTTP 400 입력 오류, 401 미인증, 403 권한 없음, 404 미존재, 409 상태/버전 충돌. 동일 주문 등록 키의 다른 요청 내용은 409 처리. 자동 입금 API 및 webhook은 구현하지 않는다.

## 7. 보안 및 운영
- 비밀번호 안전한 해시, 세션 보안 쿠키, CSRF 방어, 서버 권한 검증, 입력 검증, 요청 크기 및 로그인 시도 제한. 비밀정보 .env(커밋 금지).
- 제조 화면에는 불필요한 입금자명/확인 메모 숨김. 은행 계좌번호, 인증정보, 원본 알림 등은 수집하지 않는다.
- 결제 확인/취소/상태 변경 감사 로그. 개인정보 최소 수집, 보존기간 운영자 협의. 암호화 백업 및 복구 테스트.
- 네트워크 장애 시 마지막 갱신 시각과 연결 오류 표시. 결제 성공 응답 확인 전 완료 표시 금지. 재연결 시 서버 상태 재조회.

## 8. 구현 단계 및 완료 조건
| 단계 | 작업 | 예상 순수 개발일 |
|---|---|---|
| 1 | 프로젝트 초기화, DB, 인증, 공통 UI, 메뉴 CRUD | 2–3 |
| 2 | 주문/장바구니/결제 대기 목록/수동 결제 | 2–3 |
| 3 | 현재 주문/History/기기 간 자동 갱신 | 1–2 |
| 4 | 통합 테스트, 보안, Docker 배포, 백업/복구 | 1–2 |
총 6–10 개발일 추정(1인 기준, 실제 환경 및 Codex 활용에 따라 변동). 은행 연동 사전 검증은 MVP 선행 조건이 아니다.

## 9. 테스트 및 인수 기준
- 메뉴 가격 0/수정/비활성화, 이미지 없는 메뉴, 수량/총액 서버 검증, 주문 스냅샷 유지.
- 노트북 1366×768 및 태블릿 768×1024/1024×768, 터치 버튼 최소 44px, 핵심 화면 가로 스크롤 방지.
- 유료 주문은 결제 대기, 수동 확인 후 제조 대기, 무료 주문은 즉시 제조 대기.
- 결제 버튼 중복 클릭, 동시 결제, 취소 주문 결제 시도, 미결제 제조 시도, 권한 오류, 네트워크 실패 및 재시도 검증.
- 두 기기 간 주문 상태 갱신 목표 5초 이내(정상 연결 기준). 재시작 후 데이터 유지. 제조 완료 시 History 이동 및 집계 정확성.
- 단위 테스트(가격/상태 전이), API 통합 테스트(DB 트랜잭션), Playwright E2E, lint/typecheck/build 통과. 은행 계정이나 Android 기기 없이 전체 테스트 가능.

## 10. 권장 디렉터리
```text
simple-pos/
  app/                 # 4개 화면 및 API routes
  components/          # 공통 UI, 메뉴 카드, 장바구니
  lib/                 # DB, 인증, 주문, validation
    payments/          # 독립 수동 결제 서비스
  prisma/              # schema, migrations, seed
  tests/               # unit, integration, e2e
  docs/                # 운영 매뉴얼 및 향후 확장 계획
  storage/             # 영속 이미지/DB (gitignore)
  .env.example
  compose.yaml
  README.md
  POS_DEVELOPMENT_PLAN_V2.md
```

## 11. 향후 고도화 (현재 구현 금지)
카카오뱅크 모임통장 공식 API 이용 가능 여부 및 오픈뱅킹 자격 확인, Android 알림 수집/MacroDroid PoC, 계좌 식별/거래시각/입금자명/금액 검증, 개인정보 동의 및 약관 확인, 중복 방지, 모호한 입금 수동 검토, 원장 대조 및 감사 기록. 실제 알림은 은행 승인 데이터가 아니므로 자동 확정 여부는 검증 후 별도 결정한다. 기존 결제 서비스와 주문 상태 전이를 재사용하고 필요 시 DB 마이그레이션으로 자동 확인 출처를 추가한다. 기존 수동 확인 기능은 유지한다.

## 12. Codex 작업 지침
- 이 파일을 최신 요구사항으로 사용한다. 이전 계획서의 자동 입금 연동 요구사항은 폐기하고 MVP에서 구현하지 않는다.
- 기존 코드가 있다면 먼저 조사하고 사용자 변경을 덮어쓰지 않는다. 없다면 Next.js 프로젝트를 초기화한다.
- 단계별 구현 후 lint/typecheck/test/build 실행 및 결과 보고. 실제 금융 연동, mock webhook, 알림 파서, 자동 매칭 관련 코드는 작성하지 않는다.
- README에 로컬 실행, Docker 실행, 환경변수, 기기 연결, 수동 결제 절차, 백업/복구 방법을 작성한다.
- 각 단계 종료 시 변경 파일, 검증 결과, 미해결 사항, 다음 단계 보고. 실제 외부 공개 배포는 사용자 승인 전 금지.
- 미확정 운영 사항: 서버 위치, 사용자 계정 운영 방식, 결제 후 취소/환불 정책, 데이터 보존기간. 초기 기본값은 단일 내부 매장, KRW, 주문 후 수동 입금 확인, 결제 완료 후 제조 시작이다. 변경이 필요하면 사용자와 협의한다.
