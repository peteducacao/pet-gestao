// Teste estático da abertura do PET Gestão. Sem API, usuários ou banco.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html=readFileSync("index.html","utf8");
const app=readFileSync("app-live.js","utf8");
const sw=readFileSync("sw.js","utf8");
assert.match(html,/html\.pet-booting\s+\.app-shell\{visibility:hidden!important\}/);
assert.match(html,/html\.pet-booting #startup-loading\{/);
assert.match(html,/<div id="startup-loading" role="status"/);
assert.match(html,/class="startup-splash-waves"/);
assert.match(html,/class="startup-splash-body"/);
assert.match(html,/<img class="startup-splash-logo" src="assets\/gestao-icon.svg/,"A marca da animação precisa vir do SVG comum.");
assert.match(html,/<h1 class="startup-splash-title">PET Gestão<\/h1>/);
assert.match(html,/Preparando sua área de trabalho/);
assert.match(html,/PET Gestão \| PET Educação UFS/);
assert.match(html,/class="startup-splash-dots"/);
assert.match(html,/class="startup-logo-frame"/);
assert.match(html,/@keyframes pet-logo-shine/,"Reflexo luminoso precisa passar pela marca.");
assert.match(html,/startup-logo-frame::after/,"Brilho só no quadrado do símbolo.");
assert.match(html,/pet-splash-pulse 1\.25s/);
assert.match(html,/translateY\(-10px\)/);
assert.match(html,/@media\(prefers-reduced-motion:reduce\)/);
assert.doesNotMatch(html,/startup-loading-card|startup-spinner/,"O card antigo de conexão não pode permanecer na abertura.");
const starts=html.match(/id="startup-loading"/g)||[];
assert.equal(starts.length,1,"Deve existir apenas uma tela de abertura.");
assert.match(app,/finally\{document\.documentElement\.classList\.remove\("pet-booting"\)\}/,
 "A tela deve sumir mesmo após falha do bootstrap.");
assert.match(sw,/CACHE_NAME="pet-gestao-public-shell-v[0-9a-z-]+"/,
 "O cache PWA precisa ser versionado.");
assert.doesNotMatch(sw,/CACHE_NAME="pet-gestao-public-shell-v20261121-perfil-mobile-v9"/,
 "O cache anterior do aplicativo não pode continuar ativo.");
assert.match(sw,/\.\/index\.html/,"O index deve ficar disponível no cache offline.");
const openingTags=html.match(/<svg\b/g)||[];
const closingTags=html.match(/<\/svg>/g)||[];
assert.equal(openingTags.length,closingTags.length,"Todos os SVGs precisam estar fechados.");
console.log("OK: tela de abertura, acessibilidade, estado inicial e atualização PWA.");

const gradle=readFileSync("android-app/app/build.gradle","utf8");
const version=gradle.match(/versionName\s+'([^']+)'/)?.[1];
assert.ok(version,"Versão do APK definida.");
const webVersion=html.match(/name="pet-gestao-version" content="([^"]+)"/)?.[1];
assert.match(webVersion||"",/^\d+\.\d+\.\d+$/,"Versão web definida em formato semântico.");
assert.match(version,/^\d+\.\d+\.\d+$/,"Versão do APK em formato semântico.");
assert.ok(html.includes('nativeVersion===webVersion?"Versão "+nativeVersion:"APK "+nativeVersion+" · Web "+webVersion'),"Quando as versões diferem, a interface precisa distinguir o APK da versão web.");
assert.equal((html.match(/data-pet-version>/g)||[]).length,2,"Versão aparece na abertura e no rodapé.");
const footer=html.match(/<footer class="footer">([\s\S]*?)<\/footer>/)?.[1]||"";
assert.match(footer,/<div class="footer-brand"><strong>PET Educação<\/strong><span>Universidade Federal de Sergipe<\/span><\/div>/,"Identificação institucional em grupo próprio.");
assert.match(footer,/<div class="footer-meta"><a class="footer-privacy" href="\.\/privacidade\.html"[^>]*>Privacidade e dados pessoais<\/a><small class="pet-app-version" data-pet-version>/,"Privacidade e versão organizadas sem separadores soltos.");
assert.equal((footer.match(/data-pet-version>/g)||[]).length,1,"Rodapé possui uma única versão.");
assert.match(html,/startup-splash-version\{[\s\S]*?bottom:calc\(16px \+ env\(safe-area-inset-bottom,0px\)\)/,"Versão discreta na parte inferior da abertura.");
const activity=readFileSync("android-app/app/src/main/java/br/ufs/peteducacao/gestao/MainActivity.java","utf8");
assert.ok(activity.includes('BuildConfig.VERSION_NAME'),"Android informa a versão instalada, sem confundir versão web com APK.");
console.log("OK: versão real no rodapé e abertura.");
