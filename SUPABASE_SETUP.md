# Supabase에서 직접 할 작업

프로젝트: `lwgoxpyrttxvoppcwbip` (`madang`)

## 1. 실제 테이블 정의 확인

2026-12-15 대시보드 Table Editor에서 `books.id=int8`, `orders.id=int8`, `orders.user=uuid`,
`orders.book=int8`, `quantity/unit_price=int4`를 확인했습니다. 원래 orders는 0건이었습니다.
앱은 주문 ID를 직접 만들지 않으며 DB 기본값으로 생성합니다. int8 ID는 API 조회에서 text로 변환해 정밀도를 보존합니다.

SQL Editor에서 [supabase/01-inspect.sql](supabase/01-inspect.sql)을 실행하세요.
id가 primary key이고 orders.id가 identity 또는 자동 증가 기본값인지 확인하세요.
`user → auth.users.id`, `book → public.books.id` 외래 키와 created/updated의 `now()` 기본값도 확인하세요.
테이블 자료형이나 ID를 임의 변환하지 마세요.

## 2. RLS 적용

[supabase/02-rls.sql](supabase/02-rls.sql)을 확인하고 SQL Editor에서 실행하세요.

- books: 비회원과 회원 모두 읽기만 가능
- orders: 로그인한 회원 본인의 행만 SELECT/INSERT 가능
- 다른 회원 ID로 주문 만들기, 주문 단가·도서명 조작은 INSERT 정책이 차단
- UPDATE/DELETE 권한은 주지 않음
- 기존 다른 정책이 있으면 자동 삭제하지 않고 전체 트랜잭션을 중단함

정책은 OR로 결합될 수 있으므로 기존 `using (true)` 같은 공개 주문 정책이 남아 있으면 안 됩니다.
프론트엔드의 `.eq('user', id)`는 편의 필터이고, 실제 접근 제한은 서버 RLS가 수행합니다.
이 SQL 파일은 GitHub 업로드나 npm 실행만으로 Supabase에 자동 적용되지 않습니다.

## 3. 이메일 인증과 URL

Authentication → URL Configuration:

- Site URL: `https://jangeunhea94.github.io/`
- Redirect URLs: `https://jangeunhea94.github.io/`, `http://127.0.0.1:5173/`, `http://127.0.0.1:4173/`

Authentication의 Email 가입을 활성화하세요. Confirm email 설정에 따라 앱은 이메일 인증 안내를 표시합니다.
Confirm email을 껐더라도 가입 직후 세션을 정리하므로 로그인 화면에서 별도로 로그인합니다.
가입 이메일이 이미 있는 경우 Supabase가 보안상 동일한 응답을 줄 수 있어 확정 대신 안내 문구를 표시합니다.
메일 발송 제한 오류가 발생하면 기다린 후 다시 시도하세요.

## 4. 공개 키

Settings → API Keys의 publishable 키 또는 legacy anon 키만 `.env`에 사용합니다.
`VITE_` 변수는 빌드 결과에서 공개됩니다. `.env`를 Git에서 제외해도 번들에 들어간 공개 키는 숨겨지지 않습니다.
secret/service_role 키, DB 비밀번호, 관리 토큰은 브라우저와 GitHub에 넣지 않습니다.

## 5. 두 계정으로 서버 접근 제한 검증

1. 일반 회원 A/B로 각각 가입·이메일 인증·로그인하고 서로 다른 모의 주문을 만듭니다.
2. 각 회원의 주문만 표시되는지 확인합니다. 단가·합계·한국 시간과 최신 순서도 확인합니다.
3. 로그아웃하면 주문 목록이 바로 사라지고, 새 계정 로그인 뒤 예전 응답이 표시되지 않아야 합니다.
4. 개발자 도구에서 A의 인증 요청의 `user` 필터를 없애거나 B의 ID로 바꿔도 B의 주문은 반환되면 안 됩니다.
5. A의 인증으로 B의 ID를 `user`에 넣어 INSERT하면 RLS 위반으로 거절되어야 합니다.
6. 비회원은 orders를 읽거나 만들 수 없어야 합니다. books는 읽을 수 있어야 합니다.
7. 수량 0·음수·소수, 단가/도서명 조작도 서버가 거절하는지 확인하세요.
8. SQL Editor의 postgres 역할은 RLS를 우회하므로 그것만으로 보안 검증을 완료했다고 판단하지 마세요.

## 데이터 이전 범위

PocketBase 원본 데이터와 회원은 자동 복사하지 않습니다. 이 버전은 Supabase에 이미 만든 books/orders와 Supabase Auth를 사용합니다.
PocketBase 사용자 비밀번호·인증 토큰은 Supabase Auth로 옮기지 않으며, Supabase에서 새로 가입해야 합니다.

참고: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [API 키](https://supabase.com/docs/guides/api/api-keys)
