# 반편성 프로그램

중학교 신입생 반배정과 진급반 편성을 도와주는 프로그램입니다. 설치하지 않고 HTML 파일 하나를 엣지나 크롬으로 열어 씁니다.

- **진급**: 나이스에서 내려받은 반편성(가배정) 엑셀을 올리면, 분리할 학생 같은 조건에 맞게 반을 고칩니다. 성적이 고르게 되도록 다시 배정하거나, 가배정을 최대한 유지할 수 있습니다.
- **신입생**: 신입생 명단을 올리면 출신초와 남녀 수가 고르게 되도록 반을 나눕니다.
- 결과는 엑셀로 내려받습니다. 진급은 나이스에 올릴 때 쓰는 도움 서식도 받을 수 있습니다.

## 쓰는 방법

[`dist`](dist) 폴더에서 `반편성 프로그램.html`을 내려받아 더블클릭합니다. 첫 화면의 [가상 학생으로 체험하기]를 누르면 엑셀 없이 써 볼 수 있습니다. 자세한 내용은 같은 폴더의 `사용설명서.pdf`에 있습니다.

## 학생 자료

프로그램은 학생 자료를 인터넷으로 보내지 않고, 자동으로 저장하지도 않습니다. [작업 저장]으로 만든 파일은 비밀번호로 암호화됩니다.

**실제 학생 자료를 이 저장소나 이슈에 올리지 마세요.** `sample`과 시험에 나오는 학생은 모두 지어낸 것입니다.

## 개발

Node.js만 있으면 되고, 따로 설치할 패키지는 없습니다.

- `npm test` 시험
- `npm run build` `src`를 `dist/반편성 프로그램.html` 하나로 합치기
- `npm run manual` `docs/사용설명서.html`을 크롬이나 엣지로 인쇄해 PDF 만들기
- `npm run demo` 가상 학생으로 계산 결과만 보기

| 파일 | 하는 일 |
|---|---|
| `src/engine.js` | 배정 계산(화면과 무관) |
| `src/roster.js` | 엑셀 명단 읽기, 결과 표 만들기 |
| `src/xlsx.js`, `src/xlsx-read.js` | 엑셀 파일 만들기, 읽기 |
| `src/demo.js` | 체험하기와 시험에 쓰는 가상 학생 |
| `src/vault.js` | 작업 파일 암호화 |
| `src/app.js`, `src/style.css` | 화면 |

## 글꼴과 아이콘

- [Pretendard](https://github.com/orioncactus/pretendard): SIL Open Font License 1.1 (`licenses/Pretendard-OFL.txt`). 쓰는 글자만 뽑아 넣었습니다.
- [Material Symbols](https://github.com/google/material-design-icons): Apache License 2.0 (`licenses/MaterialSymbols-Apache-2.0.txt`)
