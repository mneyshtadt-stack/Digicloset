'use strict';
const $=i=>document.getElementById(i);
const type=t=>{$('p').type=$('r').type=t;$('s').checked=t==='text'};
$('s').onchange=()=>type($('s').checked?'text':'password');
$('g').onclick=()=>{ // 20 characters out of 31 is 99 bits
 const a='abcdefghjkmnpqrstuvwxyz23456789',out=[];
 while(out.length<20){const n=crypto.getRandomValues(new Uint8Array(1))[0];if(n<248)out.push(a[n%a.length])}
 $('p').value=$('r').value=out.join('').replace(/(.{5})(?=.)/g,'$1-');type('text');$('m').className='';$('m').textContent='Save this password before you go on.';
};
$('f').onsubmit=async e=>{
 e.preventDefault();const p=$('p').value,bad=t=>{$('m').className='bad';$('m').textContent=t};
 if(p!==$('r').value)return bad('The two passwords are different.');
 if(p.trim().length<16||new Set(p).size<6)return bad('That password is too easy to guess. Use at least 16 varied characters.');
 $('b').disabled=true;$('m').className='';$('m').textContent='Working…';
 try{const l=await makeLock(p);await openLock(l,p);$('c').value='closet1.'+btoa(JSON.stringify(l));$('p').value=$('r').value='';$('f').hidden=true;$('done').hidden=false}
 catch{bad('That did not work in this browser. Try Chrome.')}
 $('b').disabled=false;
};
$('y').onclick=async()=>{try{await navigator.clipboard.writeText($('c').value)}catch{$('c').select();document.execCommand('copy')}$('n').textContent='Copied. Now paste it in the project chat.'};
