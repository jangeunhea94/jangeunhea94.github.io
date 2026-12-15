# 마당서점 · Supabase

원본 `E:\pocket`을 보존하고 `E:\supabase_madang`에서 사용하는 별도 버전입니다.
HTML·CSS·JavaScript 화면을 유지하며 Supabase Auth, books 조회·검색, 모의 주문 저장·내 주문 조회를 사용합니다.
실제 결제와 배송은 없습니다.

## 설치·실행

Node.js 22.12 이상(권장 24)을 설치한 뒤 이 폴더의 터미널에서 실행합니다.

```powershell
npm ci
Copy-Item .env.example .env
# .env에 프로젝트 URL과 publishable/anon 공개 키를 입력
npm run dev
```

이미 `.env`가 설정되어 있다면 덮어쓰지 마세요. 로컬 주소는 `http://127.0.0.1:5173/`입니다.
환경변수를 읽기 때문에 index.html 더블클릭이나 VS Code Live Server 대신 `npm run dev`로 실행합니다.
HTML/CSS/JS 저장 시 화면에 반영됩니다. `.env` 변경 후에는 서버를 다시 시작하세요.

```powershell
npm test
npm run build
npm run preview
npm run verify:live
```

- test: 서비스 요청·인증·권한 경계 및 실제 HTML을 사용한 화면 동작 검사
- build: 공개 키와 확인된 ID 자료형 검사 후 `dist/` 생성
- preview: 빌드 결과를 `http://127.0.0.1:4173/`에서 확인
- verify:live: 실제 Supabase에 읽기만 수행하며 도서 조회·검색 확인. 회원/주문을 만들지 않음

## 파일

- `index.html`, `style.css`: 기존 반응형 화면과 입력 이름표
- `app.js`: 화면·실시간 검색·회원 및 주문 상태
- `supabase.js`: 공개 설정 검사, Supabase SDK 요청, int8 ID 처리
- `.env`: 로컬 연결 정보(Git 제외)
- `.env.example`: 공유 가능한 설정 예제
- `supabase/`: 자료형 확인 SQL과 RLS SQL
- `SUPABASE_SETUP.md`: 사용자가 Supabase에서 직접 적용할 설정 및 두 계정 검증 절차
- `.github/workflows/pages.yml`: GitHub Pages 빌드·배포

## 보안과 검증 범위

회원 입력과 주문은 SDK 데이터 인수로 전송하고 SQL 문자열을 직접 만들지 않습니다.
검색은 `ilike` 값 인수를 사용하고 `%`, `_`, `\`를 이스케이프합니다. 서버 문자열은 `textContent`로 표시합니다.
입력 검사와 사용자 ID 필터는 서버 권한을 대체하지 않습니다. RLS SQL을 실제 Supabase에서 적용해야 합니다.
단가·도서명은 주문 당시 값으로 보존하고 서버 INSERT 정책은 등록된 도서 값과 일치하는지 확인합니다.
비밀번호·토큰·원본 Auth 오류 객체는 콘솔에 출력하지 않습니다.

## GitHub Pages

요청한 사용자 사이트 저장소는 `jangeunhea94/jangeunhea94.github.io`이며 주소는 `https://jangeunhea94.github.io/`입니다.
Settings → Pages → Source를 GitHub Actions로 설정하고 다음 **Variables**를 설정합니다(Secrets가 아닌 공개 값).

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_ORDERS_ID_TYPE` = `int8`

워크플로가 `.env` 없이 이 공개 변수로 빌드합니다. `.env`, node_modules, dist는 소스 커밋에 넣지 않습니다.
RLS·Auth 리디렉션 설정은 `SUPABASE_SETUP.md`에 따라 Supabase에서 별도로 적용하세요.
