/**
 * The page on the content host that runs a SCORM package. It gives the SCO `window.API`
 * (SCORM 1.2) or `window.API_1484_11` (SCORM 2004) in its parent frame, keeps the run-time data
 * in memory, and commits it to Axumia. Only Axumia writes this script; the package runs in the
 * inner frame on the same origin, which is what SCORM's API discovery requires.
 */
export function scormWrapperHtml(opts: {
  title: string;
  kind: 'scorm12' | 'scorm2004';
  values: Record<string, string>;
  launchSrc: string;
  commitUrl: string;
  parentOrigins: string[];
  nonce: string;
}): string {
  const data = JSON.stringify({
    kind: opts.kind,
    values: opts.values,
    commitUrl: opts.commitUrl,
    parentOrigins: opts.parentOrigins,
  }).replace(/</g, '\\u003c');
  const esc = (s: string) =>
    s.replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c]!,
    );
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(opts.title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#fff}iframe{border:0;width:100%;height:100%;display:block}</style>
</head><body>
<script type="application/json" id="axm-data" nonce="${opts.nonce}">${data}</script>
<script nonce="${opts.nonce}">${RUNTIME}</script>
<iframe id="sco" title="${esc(opts.title)}" src="${esc(opts.launchSrc)}" allow="fullscreen; autoplay"></iframe>
</body></html>`;
}

/** The run-time in plain ES2017 so it works in every browser a learner may have. */
const RUNTIME = `(function () {
  'use strict';
  var cfg = JSON.parse(document.getElementById('axm-data').textContent);
  var v12 = cfg.kind === 'scorm12';
  var values = cfg.values;
  var state = 0; // 0 not started, 1 running, 2 finished
  var lastError = '0';
  var dirty = false;
  var RO12 = ['cmi.core.student_id','cmi.core.student_name','cmi.core.credit','cmi.core.entry','cmi.core.total_time','cmi.core.lesson_mode','cmi.launch_data','cmi.student_data.mastery_score','cmi.core._children','cmi.core.score._children'];
  var WO12 = ['cmi.core.exit','cmi.core.session_time'];
  var RO04 = ['cmi.learner_id','cmi.learner_name','cmi.credit','cmi.entry','cmi.total_time','cmi.mode','cmi.launch_data','cmi.scaled_passing_score','cmi.completion_threshold','cmi._version'];
  var WO04 = ['cmi.exit','cmi.session_time'];
  var VOCAB12 = {'cmi.core.lesson_status':['passed','completed','failed','incomplete','browsed','not attempted'],'cmi.core.exit':['time-out','suspend','logout','']};
  var VOCAB04 = {'cmi.completion_status':['completed','incomplete','not attempted','unknown'],'cmi.success_status':['passed','failed','unknown'],'cmi.exit':['time-out','suspend','logout','normal','']};
  var MSG = v12
    ? {'0':'No error','101':'General exception','201':'Invalid argument error','202':'Element cannot have children','203':'Element not an array','301':'Not initialized','401':'Not implemented error','402':'Invalid set value, element is a keyword','403':'Element is read only','404':'Element is write only','405':'Incorrect data type'}
    : {'0':'No Error','101':'General Exception','103':'Already Initialized','104':'Content Instance Terminated','112':'Termination Before Initialization','113':'Termination After Termination','122':'Retrieve Data Before Initialization','123':'Retrieve Data After Termination','132':'Store Data Before Initialization','133':'Store Data After Termination','142':'Commit Before Initialization','143':'Commit After Termination','201':'General Argument Error','301':'General Get Failure','351':'General Set Failure','391':'General Commit Failure','401':'Undefined Data Model Element','403':'Data Model Element Value Not Initialized','404':'Data Model Element Is Read Only','405':'Data Model Element Is Write Only','406':'Data Model Element Type Mismatch','407':'Data Model Element Value Out Of Range'};
  if (!v12) values['cmi._version'] = '1.0';
  var CHILDREN = v12
    ? {'cmi.core._children':'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time','cmi.core.score._children':'raw,min,max','cmi.objectives._children':'id,score,status','cmi.interactions._children':'id,objectives,time,type,correct_responses,weighting,student_response,result,latency'}
    : {'cmi.score._children':'scaled,raw,min,max','cmi.objectives._children':'id,score,success_status,completion_status,progress_measure,description','cmi.interactions._children':'id,type,objectives,timestamp,correct_responses,weighting,learner_response,result,latency,description'};
  function counted(key) {
    var m = /^cmi\\.(objectives|interactions)\\._count$/.exec(key);
    if (!m) return null;
    var n = 0;
    Object.keys(values).forEach(function (k) {
      var x = new RegExp('^cmi\\\\.' + m[1] + '\\\\.(\\\\d+)\\\\.').exec(k);
      if (x) n = Math.max(n, Number(x[1]) + 1);
    });
    return String(n);
  }
  function ok(code) { lastError = code; return code === '0'; }
  function post(finish) {
    var body = JSON.stringify({ values: values, finish: finish });
    try {
      fetch(cfg.commitUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true, credentials: 'omit' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (res) { if (res && finish) tell(res.done); })
        .catch(function () {});
    } catch (e) {}
    dirty = false;
  }
  function tell(done) {
    for (var i = 0; i < cfg.parentOrigins.length; i++) {
      try { window.parent.postMessage({ type: 'axumia:package', done: !!done }, cfg.parentOrigins[i]); } catch (e) {}
    }
  }
  function init(arg) {
    if (arg !== '') return ok('201') && 'false';
    if (state === 1) { ok(v12 ? '101' : '103'); return 'false'; }
    if (state === 2) { ok(v12 ? '101' : '104'); return 'false'; }
    state = 1; ok('0'); return 'true';
  }
  function finish(arg) {
    if (arg !== '') { ok('201'); return 'false'; }
    if (state === 0) { ok(v12 ? '301' : '112'); return 'false'; }
    if (state === 2) { ok(v12 ? '101' : '113'); return 'false'; }
    state = 2; post(true); ok('0'); return 'true';
  }
  function get(key) {
    if (state === 0) { ok(v12 ? '301' : '122'); return ''; }
    if (state === 2 && !v12) { ok('123'); return ''; }
    key = String(key);
    if (CHILDREN[key]) { ok('0'); return CHILDREN[key]; }
    var c = counted(key); if (c !== null) { ok('0'); return c; }
    if ((v12 ? WO12 : WO04).indexOf(key) >= 0) { ok(v12 ? '404' : '405'); return ''; }
    if (Object.prototype.hasOwnProperty.call(values, key)) { ok('0'); return values[key]; }
    if (/^cmi\\.(core\\.lesson_location|location|suspend_data|core\\.score\\.(raw|min|max)|score\\.(scaled|raw|min|max)|progress_measure|comments|objectives\\.|interactions\\.)/.test(key)) { ok(v12 ? '0' : '403'); return ''; }
    ok(v12 ? '401' : '401'); return '';
  }
  function set(key, value) {
    if (state === 0) { ok(v12 ? '301' : '132'); return 'false'; }
    if (state === 2) { ok(v12 ? '101' : '133'); return 'false'; }
    key = String(key); value = String(value);
    if (/\\._(children|count|version)$/.test(key)) { ok(v12 ? '402' : '404'); return 'false'; }
    if ((v12 ? RO12 : RO04).indexOf(key) >= 0) { ok(v12 ? '403' : '404'); return 'false'; }
    var vocab = (v12 ? VOCAB12 : VOCAB04)[key];
    if (vocab && vocab.indexOf(value) < 0) { ok(v12 ? '405' : '406'); return 'false'; }
    if (/score\\.(raw|min|max|scaled)$|progress_measure$/.test(key) && value !== '' && isNaN(Number(value))) { ok(v12 ? '405' : '406'); return 'false'; }
    if (key === 'cmi.score.scaled' && (Number(value) < -1 || Number(value) > 1)) { ok('407'); return 'false'; }
    if (!/^cmi\\./.test(key)) { ok(v12 ? '401' : '401'); return 'false'; }
    if (key.length > 255 || value.length > (v12 ? 4096 : 64000)) { ok(v12 ? '405' : '407'); return 'false'; }
    values[key] = value; dirty = true; ok('0'); return 'true';
  }
  function commit(arg) {
    if (arg !== '') { ok('201'); return 'false'; }
    if (state === 0) { ok(v12 ? '301' : '142'); return 'false'; }
    if (state === 2) { ok(v12 ? '101' : '143'); return 'false'; }
    post(false); ok('0'); return 'true';
  }
  function err() { return lastError; }
  function errString(c) { return MSG[String(c)] || ''; }
  function diag(c) { return MSG[String(c || lastError)] || ''; }
  if (v12) {
    window.API = { LMSInitialize: init, LMSFinish: finish, LMSGetValue: get, LMSSetValue: set, LMSCommit: commit, LMSGetLastError: err, LMSGetErrorString: errString, LMSGetDiagnostic: diag };
  } else {
    window.API_1484_11 = { Initialize: init, Terminate: finish, GetValue: get, SetValue: set, Commit: commit, GetLastError: err, GetErrorString: errString, GetDiagnostic: diag, version: '1.0' };
  }
  setInterval(function () { if (state === 1 && dirty) post(false); }, 30000);
  window.addEventListener('pagehide', function () { if (state === 1) { state = 2; post(true); } });
})();`;
