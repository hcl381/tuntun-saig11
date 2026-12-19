// Shared, locally drawn artwork. Each dolphin inherits its owner's color.
const iconPaths={
 user:'M5 20v-1a7 5 0 0 1 14 0v1 M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
 group:'M3 20v-1a6 5 0 0 1 12 0v1 M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z M16 5a3.5 3.5 0 0 1 0 6.5M17 15q4 1 4 5',
 eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
 reset:'M3.5 10a8.5 8.5 0 1 1 1.1 6 M3 4v6h6',
 code:'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
 send:'M21 3L2 11l8 3 3 8 8-19ZM10 14L21 3',
 clock:'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2',
 pin:'M19 10q0 5-7 12-7-7-7-12a7 7 0 1 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
 coin:'M12 3a9 9 0 1 0 .01 0M12 7l1.4 3.1 3.5.5-2.5 2.5.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.5 3.5-.5Z',
 task:'M9 5H6a2 2 0 0 0-2 2v13q0 1 2 1h12q2 0 2-2V7q0-2-2-2h-3M9 4q0-1 1-1h4q1 0 1 1v3H9ZM8 12h8M8 16h5',
 box:'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M7 5l9 5',
 chat:'M21.5 11.5a9.5 8.5 0 0 1-12 8.3L4 21l.8-4a9.5 8.5 0 1 1 16.7-5.5ZM8 12h.2M12 12h.2M16 12h.2',
 arrow:'M5 12h14m-6-6 6 6-6 6',right:'M10 6l6 6-6 6',close:'M6 6l12 12M18 6 6 18',
 tick:'M4 12l5 5 11-11', bolt:'M14 2 3 14h7l-1 8 12-13h-8Z',
 edit:'m4 16-1 5 5-1L21 7 17 3ZM14 6l4 4',star:'m12 2 3 6.6 7 1-5.1 5 1.3 7L12 18l-6.2 3.6 1.3-7-5.1-5 7-1Z',
 home:'M3 21h18M6 21V4h12v17M10 21v-5h4v5M10 8h.1M14 8h.1M10 12h.1M14 12h.1',
 route:'M4 6a2 2 0 1 0 .01 0M20 14a2 2 0 1 0 .01 0M7 8h9q3 0 3-3M17 16H8q-3 0-3 3',
 shield:'M12 2l8 3v6q0 7-8 11-8-4-8-11V5ZM8 12l3 3 5-6',
 copy:'M9 9h12v12H9ZM5 15H3V3h12v2',
 info:'M12 3a9 9 0 1 0 .01 0M12 11v6M12 7.5h.01'
}
function ic(k,w=18){return '<svg aria-hidden="true" width="'+w+'" height="'+w+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+iconPaths[k]+'"/></svg>'}
document.getElementById('art').innerHTML=`<svg width="0" height="0">
<defs>
<linearGradient id="sheen" x2=".32" y2="1"><stop stop-color="white" stop-opacity=".37"/><stop offset=".5" stop-color="white" stop-opacity="0"/><stop offset="1" stop-color="#143b80" stop-opacity=".24"/></linearGradient>
<g id="body">
<path d="M57 46Q42 23 57 9Q38 9 28 34Q12 42 13 62Q14 84 36 91Q58 98 85 78Q102 66 103 55Q102 50 92 50Q91 18 58 19Q45 18 32 30L23 41Q5 63 10 96L15 103Q22 76 44 79Z" fill="none"/>
<path id="skin" d="M28 85C27 77 35 73 44 78C66 89 93 75 103 61Q111 48 94 50C93 28 77 16 55 18Q49 12 51 5Q36 5 32 23C13 34 10 58 17 78Q22 89 22 93Q18 84 5 87Q3 99 22 100Q33 116 42 105Q39 93 28 95Q29 90 28 85Z" fill="currentColor"/>
<use href="#skin" fill="url(#sheen)" style="opacity:0"/>
<path d="M28 85C27 77 35 73 44 78C66 89 93 75 103 61Q111 48 94 50C93 28 77 16 55 18Q49 12 51 5Q36 5 32 23C13 34 10 58 17 78Q22 89 22 93Q18 84 5 87Q3 99 22 100Q33 116 42 105Q39 93 28 95Q29 90 28 85Z" fill="url(#sheen)"/>
<path d="M27 83Q25 48 66 58Q94 67 104 57C102 68 73 94 44 78Q33 72 27 83Z" fill="#fffdf4"/>
<path d="M77 59q14 7 25-2" fill="none" stroke="#213969" stroke-width="2.2" stroke-linecap="round"/>
<ellipse cx="72" cy="43" rx="5.3" ry="6.7" fill="#133160"/>
<circle cx="73.5" cy="40.7" r="2" fill="#fff"/>
<ellipse cx="59" cy="52" rx="7" ry="3.6" fill="#ffa69b"/>
<path d="M32 35q7-10 20-11" fill="none" stroke="#fff" opacity=".46" stroke-width="5" stroke-linecap="round"/>
</g>
<g id="fin"><path d="M45 58Q35 57 27 68Q20 83 36 78Q49 74 51 66" fill="currentColor"/><path d="M45 58Q35 57 27 68Q20 83 36 78Q49 74 51 66" fill="url(#sheen)"/></g>
<g id="d"><use href="#body"/><use href="#fin"/></g>
<g id="hero"><use href="#body"/>
<path d="M28 52Q13 46 3 57L13 60 11 66Q24 64 31 55" fill="#ffb52f"/>
<path d="M24 50Q25 73 59 82L43 88Q20 75 18 55Z" fill="#ffca40"/>
<use href="#fin"/></g>
<g id="glint" fill="currentColor"><path d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9"/></g>
<path id="cloud" d="M0 20q0-9 13-10C16-6 40-6 45 10Q56 5 60 15Q69 15 69 20Z" fill="#fff"/>
<g id="waves">
<path d="M0 108Q25 90 59 104T125 107T195 96T280 91V159H0Z" fill="#93e2fc"/>
<path d="M0 113Q28 98 75 117T173 112T280 102V159H0Z" fill="#56c2f9"/>
<path d="M0 121Q38 100 86 125T195 116T280 116V159H0Z" fill="#269ff3"/>
<path d="M10 121h15m11-3h9m149-3h23m11 7h12M87 137h72" stroke="#fff" stroke-width="2.5" opacity=".65" stroke-linecap="round"/></g>
</defs></svg>`
function pet(color='#1488ee',hero=false){
  if(!/^#[0-9a-f]{3,8}$/i.test(color)) color='#1488ee'
  return `<svg aria-hidden="true" viewBox="0 0 111 111" style="color:${color}"><use href="#${hero?'hero':'d'}"/></svg>`
}
const portrait=`<svg class="portrait" viewBox="0 0 280 155" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
<use href="#cloud" transform="translate(-12 45) scale(1.2)"/><use href="#cloud" transform="translate(225 30) scale(.8)"/>
<circle cx="221" cy="61" r="20" fill="#ffe17f"/><use href="#cloud" transform="translate(203 56) scale(1.1)"/>
<path d="M32 82q26-32 55-8" fill="none" stroke="#66b3df" stroke-dasharray="3 4" stroke-linecap="round"/>
<g transform="translate(39 40) rotate(-19)"><path d="m0 1 30 0-16 15-3-6-4 1Z" fill="white"/><path d="M7 11 30 1 10 12 9 17Z" fill="#58abea"/></g>
<use href="#waves"/>
<g fill="#fff"><path d="M80 125q5-21 23-15-8-17 1-17 8 0 16 15 21-23 30-5 13-8 19 1 15-16 21-11t-2 13q21-10 22-1t-15 15Z"/>
<ellipse cx="86" cy="99" rx="4" ry="7" transform="rotate(-50 86 99)"/><circle cx="177" cy="89" r="3"/></g>
<use href="#hero" transform="translate(82 8) scale(1.07)" color="#108afa"/>
<use href="#glint" x="77" y="48" color="#ffb11f"/><use href="#glint" x="170" y="20" color="white"/>
<path d="M0 133Q31 110 63 128T129 130 205 124 280 128V160H0Z" fill="#fff"/>
</svg>`
const campus=`<svg class="campus" aria-hidden="true" viewBox="0 0 438 172">
<defs><linearGradient id="mist" x2="0" y2="1"><stop stop-color="#e4f7ff"/><stop offset="1" stop-color="#f9fdff"/></linearGradient></defs>
<path d="M27 125Q35 70 106 65Q162-7 239 19Q304 10 325 64Q394 56 407 125Z" fill="url(#mist)"/>
<circle cx="302" cy="53" r="21" fill="#ffdb6c"/>
<use href="#cloud" transform="translate(286 50) scale(.8)"/><use href="#cloud" transform="translate(94 44) scale(.78)"/>
<path d="M299 122V92h18V76h24v46m-271 0V92h28V69h26v53" fill="#cbe4fa"/>
<path d="M45 126Q54 90 94 115Q165 80 213 120Q279 88 327 110Q385 82 401 126" fill="#a7dfd3"/>
<g transform="translate(304 58)">
<path d="M0 69V33H77V69" fill="#ffe1b1"/><path d="M-4 34 4 22H69L80 34" fill="#629edf"/>
<path d="M19 69V18L38 4 57 18V69" fill="#fff1cf"/><path d="M14 19 38 1 62 19" fill="none" stroke="#377aca" stroke-width="5" stroke-linejoin="round"/>
<path d="M38 4V-14" stroke="#296fb8" stroke-width="2"/><path d="M39-15l17 5-17 5" fill="#ff8767"/>
<circle cx="38" cy="24" r="7" fill="white" stroke="#6da7de" stroke-width="2"/><path d="M38 20v5h4" stroke="#487db4" stroke-width="2" fill="none"/>
<path d="M29 68V49a9 9 0 1 1 18 0v19M5 39h8v12H5zm58 0h8v12h-8z" fill="#659bd4"/></g>
<path d="M53 128v-23q3-16 14-12 10-18 25-1Q107 85 107 108v20M353 127q-7-27 18-21 9-27 22 0 11-1 13 21" fill="#6bcebb"/>
<path d="M62 128h324" stroke="#bee7fc" stroke-width="10" stroke-linecap="round"/>
<path d="M15 125q57-4 96 0t102 0t118 0t90 0Q236 179 15 125Z" fill="#87dafc"/>
<path d="M130 142q-24-8-40-4 43-12 88-3t93 0 82 1q-94 37-223 6" fill="#43aff7"/>
<path d="M135 142h36m108-2h26m-192-11h22m57 21h39m95-19h23" stroke="white" stroke-width="3" stroke-linecap="round"/>
<use href="#glint" x="146" y="46" color="#ffb52f"/><use href="#glint" x="270" y="82" color="#ffb52f"/>
<path d="M181 20q5-3 10 3 2-6 9-6M83 68q5-3 10 3 2-6 9-6" fill="none" stroke="#639ed3" stroke-width="2" stroke-linecap="round"/>
<g fill="white"><path d="M126 137q-7-20 9-14-8-21 4-14l15 12q6-14 27-3l23-9q29 2 40 14 38-40 30-20 38-8 30 12 36-17 17 8 13-1 16 10Z"/></g>
<use href="#d" transform="translate(176 74) scale(-.61 .61) translate(-6 0) rotate(9 50 50)" color="#28c7a3"/>
<use href="#d" transform="translate(325 72) scale(-.62 .62) rotate(-12 50 50)" color="#ff9483"/>
<use href="#hero" transform="translate(158 24) scale(1.02) rotate(-9 50 50)" color="#148aff"/>
<g transform="translate(238 29) rotate(10)"><path d="M0 0Q0-5 6-5H28Q35-5 35 2V14Q35 21 28 21H13L6 27V21Q0 21 0 15Z" fill="#fff" stroke="#c2e5fc" stroke-width="1.5"/><path d="M17 15Q3 4 13 2Q15 2 17 5Q21-1 25 4Q28 8 17 15" fill="#ff816b"/></g>
</svg>`
const stamps=[
'<path d="M9 19 5 4M14 17 12 3" stroke="#ad5e40" stroke-width="2.2" stroke-linecap="round"/><ellipse cx="18" cy="19" rx="15" ry="7" fill="#ffbc48"/><circle cx="22" cy="13.5" r="7" fill="#fff" stroke="#efac56"/><circle cx="22" cy="13.5" r="3.5" fill="#ffab25"/><path d="M2 19H34Q32 31 21 32H15Q4 31 2 19" fill="#ff7848"/><path d="M7 22Q10 28 14 28" fill="none" stroke="#ffbf95" stroke-width="3" stroke-linecap="round"/>',
'<path d="M3 10 18 3 33 10V26L18 34 3 26Z" fill="#ffbe55"/><path d="M18 18 33 10V26L18 34Z" fill="#e28d36"/><path d="M3 10 18 3 33 10 18 18Z" fill="#ffdb93"/><path d="M8 7 23 15V22L28 19V13L13 5Z" fill="#f79344"/><path d="M7 21 14 25V28L7 24Z" fill="#fff4ca"/>',
'<rect x="6" y="3" width="23" height="29" rx="4" fill="#77a6ff" transform="rotate(-12 18 18)"/><g transform="rotate(8 17 17)"><rect x="10" y="5" width="22" height="28" rx="4" fill="#fff" stroke="#5f91f8" stroke-width="2"/><path d="M15 13h12M15 18h12M15 23h8" stroke="#80adff" stroke-width="2.5" stroke-linecap="round"/></g>']
