#!/usr/bin/env node
// 서버에 예시 내용을 채웁니다 — 화면이 비어 보이지 않도록 일정·할 일·노트·연락처·파일·익명 게시글·나와의 메시지를 넣습니다.
// 로그인한 계정 한 사람 명의로만 넣습니다 (다른 구성원 이름으로 글을 꾸미지 않음, 초대·알림도 보내지 않음).
//
// 사용:
//   SK_ID=사번 SK_PW=비밀번호 node scripts/seed-demo.mjs           # 채우기 (다시 돌려도 중복되지 않음)
//   SK_ID=사번 SK_PW=비밀번호 node scripts/seed-demo.mjs --clean   # 지우기
//
// 넣은 것은 모두 id 가 d0d0d0d0- 으로 시작합니다. --clean 은 본인이 지울 수 있는 것(일정·할 일·노트·연락처·파일)을 지우고,
// 게시글·댓글·메시지는 어드민만 지울 수 있어 남습니다 (DB 에서 id::text like 'd0d0d0d0-%' 로 한 번에 지울 수 있음).
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const env = Object.fromEntries(fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const { SK_ID, SK_PW } = process.env;
if (!SK_ID || !SK_PW) { console.error('SK_ID, SK_PW 환경변수가 필요합니다.'); process.exit(1); }
const CLEAN = process.argv.includes('--clean');
const sb = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
setTimeout(() => { console.error('시간 초과 (120초)'); process.exit(1); }, 120_000);

// ── 로그인 (앱과 같은 길: 대륜탑 인증 → 일회용 토큰 → 세션) ──
const { data: lg, error: le } = await sb.functions.invoke('daeryuntop-login', { body: { loginId: SK_ID, password: SK_PW } });
if (le || !lg?.ok) { console.error('로그인 실패:', le?.message ?? lg?.reason); process.exit(1); }
const v = await sb.auth.verifyOtp({ token_hash: lg.tokenHash, type: 'magiclink' });
if (v.error) { console.error('세션 실패:', v.error.message); process.exit(1); }
const me = v.data.user.id;
const { data: prof } = await sb.from('profiles').select('nickname, dept, firm, role').eq('id', me).single();
console.log(`로그인: ${prof.nickname} (${prof.role}, ${prof.dept ?? '부서 없음'})`);

// ── 도우미 ──
const id = (cat, n) => `d0d0d0d0-00${cat}-4000-8000-${String(n).padStart(12, '0')}`;
const EV = 'e1', TK = 'a1', TC = 'c1', NT = 'b1', CT = 'f1', DF = 'd1', PS = 'a2', CM = 'c2', MS = 'e2';
const kstToday = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const day = (n) => new Date(new Date(`${kstToday}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const at = (n, time = '00:00') => new Date(`${day(n)}T${time}:00+09:00`).toISOString();
const dow = (n) => new Date(`${day(n)}T00:00:00Z`).getUTCDay();
let fails = 0;
const run = async (label, p) => { const { error } = await p; if (error && !/duplicate key|already exists/i.test(error.message)) { fails++; console.log(`  ✗ ${label}: ${error.message}`); } return !error; };
const dept = prof.dept;

if (CLEAN) {
  const ids = (cat, n) => Array.from({ length: n }, (_, i) => id(cat, i + 1));
  for (const [table, cat] of [['events', EV], ['tasks', TK], ['task_categories', TC], ['shared_notes', NT], ['contacts', CT], ['drive_files', DF]]) {
    const { error, count } = await sb.from(table).delete({ count: 'exact' }).in('id', ids(cat, 60));
    console.log(`${table}: ${error ? '오류 ' + error.message : `${count}건 지움`}`);
  }
  console.log('게시글·댓글·메시지는 어드민만 지울 수 있어 남았습니다 (id 가 d0d0d0d0- 으로 시작).');
  process.exit(0);
}

// ── 1. 일정 ── (참석자·미리 알림 없이 — 다른 사람에게 초대 알림이 가지 않도록)
const { data: resources } = await sb.from('resources').select('id, name').eq('active', true);
const room = (name) => resources?.find((r) => r.name.includes(name))?.id ?? null;
const ev = (n, title, startDay, start, end, extra = {}) => ({
  id: id(EV, n), owner_id: me, title, starts_at: at(startDay, start ?? '00:00'), ends_at: at(extra.endDay ?? startDay, end ?? '23:59'), all_day: !start,
  place: extra.place ?? null, memo: extra.memo ?? null, scope: extra.scope ?? 'personal', dept: (extra.scope ?? 'personal') === 'dept' ? dept : null, room_id: null,
  resource_id: extra.resource ?? null, recurrence: extra.recurrence ?? 'none', recurrence_until: extra.until ?? null, recurrence_days: extra.days ?? [],
  recurrence_interval: extra.interval ?? 1, recurrence_exdates: extra.exdates ?? [], reminders: [], private: !!extra.private,
});
const deptScope = dept ? 'dept' : 'personal';
const monday = -((dow(0) + 6) % 7) - 21; // 3주 전 월요일
const events = [
  ev(1, '팀 스탠드업', monday, '09:30', '09:45', { scope: deptScope, recurrence: 'weekly', days: [1, 3, 5], memo: '어제 한 일 · 오늘 할 일 · 막힌 것' }),
  ev(2, 'SKYNET 배포 점검 회의', 1, '14:00', '15:00', { scope: deptScope, place: '본사 소회의실 A', resource: room('소회의실 A'), memo: '웹 배포(CloudFront) 전환 확인, PC 앱 설치 파일 재빌드 일정' }),
  ev(3, '전 지점 화상 조회', 2, '09:30', '09:50', { scope: 'firm', place: '화상' }),
  ev(4, '대륜탑 연동 회의 (송무팀)', 3, '16:00', '17:00', { scope: 'firm', place: '본사 대회의실', resource: room('대회의실'), memo: '기일 알림 연동 범위, 읽기 전용 DB 계정 논의' }),
  ev(5, '분기 보안 점검', 6, null, null, { scope: 'firm', memo: '계정 권한 · 접근 기록 · 백업 복구 훈련' }),
  ev(6, '연차', 9, null, null, { endDay: 10, scope: deptScope }),
  ev(7, '점심 약속', 0, '12:00', '13:00', { place: '1층 로비' }),
  ev(8, '월간 전체 회의', monday, '10:00', '11:00', { scope: 'firm', recurrence: 'monthly', place: '본사 대회의실' }),
  ev(9, '서버 정기 점검', monday + 1, '22:00', '23:00', { scope: deptScope, recurrence: 'weekly', memo: '스냅샷 확인 · 디스크 사용률 · 메모리' }),
  ev(10, '코드 리뷰', monday + 3, '15:00', '16:00', { scope: deptScope, recurrence: 'weekly', interval: 2 }),
  ev(11, '송년회', 16, '19:00', '21:30', { scope: 'firm', place: '장소 추후 공지' }),
  ev(12, '병원 예약', 5, '15:00', '16:00', { scope: deptScope, private: true }),
  ev(13, 'SKYNET 베타 리뷰', -5, '11:00', '12:00', { scope: deptScope, memo: '피드백 정리: 말풍선 가독성, 글자 크기, 일정 창 배치' }),
  ev(14, '1분기 로드맵 발표', 15, '14:00', '15:30', { scope: 'firm', place: '본사 대회의실' }),
  ev(15, '부하 시험 (동시 접속 500)', 7, '20:00', '22:00', { scope: deptScope, memo: '업무 시간 밖에 진행. 결과는 노트에 정리' }),
  ev(16, '신규 입사자 계정 교육', 8, '10:30', '11:30', { scope: 'firm', place: '본사 소회의실 B', resource: room('소회의실 B') }),
];
let n = 0;
for (const e of events) if (await run(`일정 ${e.title}`, sb.from('events').upsert(e))) n++;
console.log(`일정 ${n}/${events.length}`);

// ── 2. 할 일 ──
const cats = [[1, '개발'], [2, '운영'], [3, '개인']];
for (const [i, name] of cats) await run(`분류 ${name}`, sb.from('task_categories').upsert({ id: id(TC, i), user_id: me, name, sort: i }));
const tk = (i, title, due, extra = {}) => ({
  id: id(TK, i), owner_id: me, assignee_id: me, title, detail: extra.detail ?? null, due_date: due === null ? null : day(due), due_time: extra.time ?? null,
  priority: extra.priority ?? 0, category_id: id(TC, extra.cat ?? 1), room_id: null, done_at: extra.done === undefined ? null : at(extra.done, '17:30'), completion: 'any',
});
const tasks = [
  tk(1, '파일함 휴지통 자동 삭제 배치 확인', -2, { priority: 2, cat: 2, detail: '30일 지난 파일이 실제로 지워지는지 로그 확인' }),
  tk(2, '웹 배포 스크립트 사용법 README 반영', 0, { priority: 1 }),
  tk(3, '주간 보고 작성', 0, { time: '17:00', cat: 2 }),
  tk(4, '부하 시험 시나리오 작성 (동시 접속 500명)', 1, { priority: 1, detail: '로그인 몰림, 메시지 초당 5건, 회사 공용 일정 변경' }),
  tk(5, 'PC 앱 Windows 설치 파일 실행 확인', 2, { detail: '트레이 아이콘 · 알림 · 자동 실행' }),
  tk(6, '로그인 때 최근 대화만 먼저 받도록 변경', 3, { priority: 1 }),
  tk(7, '서버 사양 표 갱신', 6, { cat: 2 }),
  tk(8, '대륜탑 읽기 전용 DB 계정 요청', 8, { cat: 2, detail: '지금은 운영 계정을 빌려 쓰는 중' }),
  tk(9, '푸시 알림 문구 검토', 12),
  tk(10, '12월 보안 점검 체크리스트 정리', null, { cat: 2 }),
  tk(11, '건강검진 예약', null, { cat: 3 }),
  tk(12, '회의록 정리 (배포 점검 회의)', -1, { done: -1 }),
  tk(13, '법인카드 영수증 제출', -3, { done: -3, cat: 3 }),
  tk(14, '로그인 화면 문구 수정', -4, { done: -4 }),
];
n = 0;
for (const t of tasks) {
  if (await run(`할 일 ${t.title}`, sb.from('tasks').upsert(t))) n++;
  await run(`담당 ${t.title}`, sb.from('task_assignees').upsert({ task_id: t.id, user_id: me, done_at: t.done_at }, { onConflict: 'task_id,user_id' }));
}
console.log(`할 일 ${n}/${tasks.length}`);

// ── 3. 나와의 메시지 방 (없으면 만듦) + 메모 몇 줄 ──
let { data: self } = await sb.from('rooms').select('id').eq('kind', 'group').eq('title', '나와의 메시지').limit(1).maybeSingle();
if (!self) {
  const rid = id('99', 1);
  await run('나와의 메시지 방', sb.rpc('create_room', { p_id: rid, p_kind: 'group', p_mode: 'private', p_title: '나와의 메시지', p_members: [] }));
  self = { id: rid };
}
const memos = [
  '배포 주소: https://d3vlln9kgzuns9.cloudfront.net',
  '서버 메모리 2GB — 동시 접속 50명 넘으면 사양 올리기',
  '할 일: 부하 시험 시나리오 → 내일까지',
  '회의에서 나온 요청: 일정 창을 PC 에서는 가운데, 폰에서는 아래에서',
  '점심 12시 1층 로비',
  '휴지통은 30일 뒤 자동 삭제. 되살리기 가능',
];
n = 0;
for (const [i, text] of memos.entries()) if (await run(`메모 ${i + 1}`, sb.rpc('post_message', { p_id: id(MS, i + 1), p_room: self.id, p_kind: 'text', p_text: text }))) n++;
console.log(`나와의 메시지 ${n}/${memos.length} (이미 있으면 0)`);

// ── 4. 노트 ──
const nt = (i, scope, title, body, extra = {}) => ({ id: id(NT, i), scope, dept: scope === 'dept' ? dept : null, room_id: scope === 'room' ? self.id : null, title, body, pinned: !!extra.pinned, allow_edit: extra.edit !== false, author_id: me });
const notes = [
  nt(1, 'firm', 'SKYNET 사용 안내 (베타)', '1. 로그인은 대륜탑 사번·비밀번호 그대로\n2. 대화: 답장은 말풍선 길게 누르기(PC 는 오른쪽 버튼)\n3. 할 일: 담당자를 여러 명 넣고 "모두 끝내야 완료"를 고를 수 있음\n4. 파일함: 지운 파일은 휴지통에 30일\n5. 불편한 점은 개발팀으로', { pinned: true, edit: false }),
  ...(dept ? [
    nt(2, 'dept', '배포 체크리스트', '□ 타입 검사 · 테스트 통과\n□ DB 변경은 시험 DB 에서 먼저\n□ 서버 함수 복사 후 재시작\n□ 웹: scripts/deploy-web-cloudfront.sh\n□ 배포 뒤 로그인 · 메시지 한 건 확인', { pinned: true }),
    nt(3, 'dept', '장애 대응 순서', '1. 서버 상태 확인 (컨테이너 12개)\n2. 메모리 · 디스크 사용률\n3. 최근 배포 되돌릴지 판단\n4. 전체 공지\n5. 원인 · 조치 기록'),
    nt(4, 'dept', `스탠드업 메모 (${kstToday.slice(5).replace('-', '/')})`, '· 웹을 CloudFront 로 옮김\n· PC 앱은 주소 정해지면 다시 빌드\n· 다음: 부하 시험'),
  ] : []),
  nt(5, 'room', '아이디어 메모', '· 메시지 검색에 날짜 범위\n· 일정에서 바로 할 일 만들기\n· 회의실 예약 현황 한눈에'),
  nt(6, 'firm', '회의실 이용 안내', '캘린더에서 일정을 만들 때 회의실을 고르면 예약됩니다. 같은 시간에 겹치면 저장되지 않습니다.\n본사 대회의실(20명) · 소회의실 A/B(6명) · 서초(8명) · 부산(10명)'),
];
n = 0;
for (const x of notes) if (await run(`노트 ${x.title}`, sb.from('shared_notes').upsert(x))) n++;
console.log(`노트 ${n}/${notes.length}`);

// ── 5. 고객·거래처 연락처 ──
const ct = (i, name, company, title, phones, email, tags, extra = {}) => ({
  id: id(CT, i), owner_id: me, shared: extra.shared !== false, name, company, title, phone: phones[0]?.value ?? null, email: email ?? null, memo: extra.memo ?? null, tags,
  phones: phones.map((p, k) => ({ ...p, primary: k === 0 })), emails: email ? [{ value: email, primary: true }] : [], address: extra.address ?? null, website: extra.website ?? null,
  share_depts: extra.depts ?? [], co_edit: true,
});
const contacts = [
  ct(1, '김클라우드', 'AWS 파트너사', '담당 매니저', [{ type: 'work', value: '02-000-1001' }, { type: 'cell', value: '010-0000-1001' }], 'cloud@example.com', ['인프라', '계약'], { memo: '월 비용 문의 · 계정 한도 상향' }),
  ct(2, '박보안', '보안 관제 업체', '팀장', [{ type: 'cell', value: '010-0000-1002' }], 'sec@example.com', ['보안'], { memo: '분기 점검 일정 조율' }),
  ct(3, '이인쇄', '복합기 유지보수', '기사', [{ type: 'cell', value: '010-0000-1003' }], null, ['총무', '장비']),
  ct(4, '정법원', '예시지방법원 전산실', '주무관', [{ type: 'work', value: '02-000-1004' }], 'court-it@example.com', ['법원'], { memo: '전자소송 연동 문의 창구' }),
  ct(5, '최도메인', '도메인 등록 대행', '상담원', [{ type: 'work', value: '1588-0000' }], 'domain@example.com', ['인프라'], { website: 'example.com' }),
  ct(6, '한통역', '프리랜서', '법정통역사 (영·중)', [{ type: 'cell', value: '010-0000-1006' }], 'han@example.com', ['통역'], { memo: '최소 2일 전 예약' }),
  ct(7, '오감정', '부동산감정평가법인', '감정평가사', [{ type: 'work', value: '02-000-1007' }, { type: 'cell', value: '010-0000-1007' }], 'oh@example.com', ['감정', '부동산'], { address: '서울 서초구 예시로 12' }),
  ct(8, '윤보험', '손해보험 보상팀', '과장', [{ type: 'cell', value: '010-0000-1008' }], 'yoon@example.com', ['보험사', '교통사고']),
  ct(9, '강택배', '택배 영업소', '소장', [{ type: 'work', value: '02-000-1009' }], null, ['배송', '총무'], dept ? { shared: false, depts: [dept] } : {}),
  ct(10, '서세무', '세무법인', '세무사', [{ type: 'work', value: '02-000-1010' }], 'tax@example.com', ['세무'], { shared: false, memo: '개인 메모: 연말정산 문의' }),
];
n = 0;
for (const x of contacts) if (await run(`연락처 ${x.name}`, sb.from('contacts').upsert(x))) n++;
console.log(`연락처 ${n}/${contacts.length}`);

// ── 6. 파일함 (작은 글 파일을 실제로 올림) ──
const pdf = (text) => { // 한 줄짜리 최소 PDF (영문만)
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const stream = `BT /F1 18 Tf 72 760 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n ').join('\n')}\ntrailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
};
const txt = (s) => Buffer.from(s, 'utf8');
const df = (i, scope, folder, name, body, mime) => ({ row: { id: id(DF, i), scope, dept: scope === 'dept' ? dept : null, room_id: scope === 'room' ? self.id : null, folder, name, size: body.length, mime, path: `${id(DF, i)}/${id(DF, i)}${path.extname(name).toLowerCase()}`, uploader_id: me }, body });
const files = [
  df(1, 'firm', '사내 규정', '정보보호 지침 (요약).txt', txt('1. 의뢰인 자료는 사건방 밖으로 내보내지 않습니다.\n2. 외부 링크 공유는 만료일과 비밀번호를 겁니다.\n3. 퇴사자 계정은 대륜탑 기준으로 자동 중지됩니다.\n'), 'text/plain'),
  df(2, 'firm', '사내 규정', '연차·휴가 운영 지침.txt', txt('연차 신청은 대륜탑 > 근태 > 휴가신청에서 합니다.\n당일 연차는 부서장에게 먼저 알립니다.\n'), 'text/plain'),
  df(3, 'firm', 'SKYNET', 'SKYNET 사용 안내.md', txt('# SKYNET 사용 안내\n\n- 로그인: 대륜탑 사번\n- 대화 · 게시판 · 캘린더 · 할 일 · 파일함 · 노트\n- PC 앱: Windows · Mac\n'), 'text/markdown'),
  df(4, 'firm', 'SKYNET', 'SKYNET-overview.pdf', pdf('SKYNET overview - sample document'), 'application/pdf'),
  df(5, 'firm', '서식', '회의록 양식.md', txt('# 회의록\n\n- 일시:\n- 참석:\n- 안건:\n- 결정:\n- 할 일 (담당 · 기한):\n'), 'text/markdown'),
  ...(dept ? [
    df(6, 'dept', '', '배포 체크리스트.md', txt('- [ ] 타입 검사\n- [ ] 테스트\n- [ ] DB 변경 시험\n- [ ] 함수 재시작\n- [ ] 웹 배포\n'), 'text/markdown'),
    df(7, 'dept', '운영', '서버 사양표.csv', txt('항목,지금,다음 단계\nEC2,t3.small 2GB,t3.medium 4GB\n디스크,80GB,100GB 단위 확장\n백업,3일 보관,7일 보관\n'), 'text/csv'),
    df(8, 'dept', '운영', '부하 시험 계획.txt', txt('목표: 동시 접속 500명\n시나리오: 아침 로그인 몰림, 메시지 초당 5건, 회사 공용 일정 변경\n측정: 응답 시간, 메모리, CPU\n'), 'text/plain'),
    df(9, 'dept', '', 'release-notes.pdf', pdf('Release notes - sample document'), 'application/pdf'),
  ] : []),
  df(10, 'room', '', '메모 모음.txt', txt('나와의 메시지에 적어 둔 메모를 모아 둔 파일입니다.\n'), 'text/plain'),
];
n = 0;
for (const f of files) {
  const ok = await run(`파일 ${f.row.name}`, sb.from('drive_files').upsert(f.row));
  if (!ok) continue;
  const up = await sb.storage.from('drive').upload(f.row.path, f.body, { contentType: f.row.mime, upsert: false });
  if (up.error && !/exists|duplicate/i.test(up.error.message)) { fails++; console.log(`  ✗ 올리기 ${f.row.name}: ${up.error.message}`); } else n++;
}
console.log(`파일 ${n}/${files.length}`);

// ── 7. 익명 게시판 글 · 댓글 ──
const posts = [
  [1, 'IT·지식재산권', 'SKYNET 써 보신 분들 어떤가요', '네이버웍스에서 넘어오면 불편한 점이 있을지 궁금합니다. 저는 할 일에 담당자를 여러 명 넣는 게 편했어요.', ['파일함 휴지통이 생겨서 실수로 지워도 되살릴 수 있는 게 좋네요.']],
  [2, '행정', '주차 등록은 어디에 말하면 되나요', '차를 바꿨는데 본사 주차 등록을 어디에 요청해야 하는지 모르겠습니다.', ['총무팀에 차량번호를 알려 주면 월말에 일괄 갱신한다고 들었습니다.']],
  [3, '기업', '사내 동호회 있나요 (풋살)', '주 1회 정도 퇴근하고 가볍게 하실 분 계시면 댓글 남겨 주세요.', []],
  [4, '민사', '야근 많은 시즌에 저녁은 어떻게 하세요', '배달도 지겹고… 본사 근처에 늦게까지 하는 괜찮은 곳 추천 부탁드립니다.', ['뒷골목 국밥집이 10시까지 합니다.', '야근 식대 한도가 조금 올랐으면 좋겠네요.']],
  [5, '기타 형사범죄', '신입인데 선배님께 질문하는 타이밍이 어렵습니다', '다들 바빠 보이셔서 언제 여쭤봐야 할지 고민입니다. 다른 분들은 어떻게 하셨나요?', ['메시지로 "잠깐 5분만"이라고 하고 질문 요지를 미리 적어 두면 좋아요.']],
  [6, '금융·회계', '연말정산 자료 제출 기한 아시는 분', '작년에는 1월 중순이었던 것 같은데 올해 공지를 못 찾겠습니다.', []],
];
n = 0;
let cn = 0;
for (const [i, field, title, body, comments] of posts) {
  const ok = await run(`글 ${title}`, sb.rpc('create_post', { p_id: id(PS, i), p_board: 'anon', p_title: title, p_body: body, p_field: field, p_notice: false, p_attachments: [], p_must_read_until: null }));
  if (ok) n++;
  for (const [k, text] of comments.entries()) if (await run(`댓글 ${title}`, sb.rpc('comment_post', { p_id: id(CM, i * 10 + k), p_post: id(PS, i), p_text: text, p_parent: null }))) cn++;
}
console.log(`익명 게시글 ${n}/${posts.length}, 댓글 ${cn} (이미 있으면 0)`);

await sb.auth.signOut();
console.log(fails ? `끝 — 실패 ${fails}건` : '끝 — 모두 들어갔습니다');
process.exit(fails ? 2 : 0);
