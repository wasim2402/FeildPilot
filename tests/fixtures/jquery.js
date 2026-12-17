import './jquery-global.js';
import select2 from 'select2';
import 'chosen-js';
import 'select2/dist/css/select2.css';
import 'chosen-js/chosen.css';

const a = new URLSearchParams(location.search).get('v') !== 'b';
const $ = window.jQuery;
if (!$.fn.select2) select2(window, $);
const opts = (names, base) => `<option value=""></option>${names.map((n, i) => `<option value="${base + i}">${n}</option>`).join('')}`;
const blocks = [
  `<div class="form-group"><label for="sch">Scheme</label><select id="sch" style="width:300px">${opts(['PMAY', 'MGNREGA', 'JJM'], a ? 1 : 40)}</select></div>`,
  `<div class="form-group"><label for="dep">Department</label><select id="dep" style="width:300px">${opts(['Health', 'Education', 'Roads'], a ? 1 : 70)}</select></div>`,
];
document.getElementById('app').innerHTML = (a ? blocks : blocks.reverse()).join('');
if (a) { $('#sch').val('2'); $('#dep').val('3'); }
$('#sch').select2({ placeholder: 'Select scheme' });
$('#dep').chosen();
window.changes = [];
$('#sch,#dep').on('change', function () { window.changes.push(this.id); });
