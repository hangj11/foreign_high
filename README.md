# 서울 외고 6곳 실시간 경쟁률 (일반전형)

이화·명덕·한영·서울·대원·대일 외고의 일반전형 경쟁률을 언어별(일본어 우선)로 보여주고,
언어 탭 안에서 학교별 경쟁률 순위를 표시합니다. 30초마다 자동 갱신.

- Next.js (App Router) + Tailwind. 환경변수/DB 불필요.
- `app/api/ratio/route.ts`: uwayapply 경쟁률 페이지(EUC-KR)를 서버에서 가져와 파싱 (15초 캐시)
- `components/ratio-dashboard.tsx`: 화면

## 배포 (Vercel)
1. GitHub에 새 저장소로 push
2. vercel.com > Add New > Project > 저장소 선택 > Deploy (설정 변경 없음)
3. 발급된 `https://<프로젝트>.vercel.app` 링크를 휴대폰에서 열기

## 로컬 실행
npm install --legacy-peer-deps && npm run dev
