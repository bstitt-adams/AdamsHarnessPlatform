const fs=require("fs");
// feature-visibility: remove 4 feature defs + preset entries
let fv=fs.readFileSync("lib/feature-visibility.ts","utf8");
for(const k of ["apolloSearch","bookACall","alignable","availability"]){
  fv=fv.replace(new RegExp("  "+k+": \{ label: [^\n]+\},\n"),"");
}
fv=fv.replace(/^\s+(apolloSearch|bookACall|alignable|availability): (true|false),\n/gm,"");
fs.writeFileSync("lib/feature-visibility.ts",fv);
// software-keys: remove apollo-search tool def
let sk=fs.readFileSync("lib/software-keys.ts","utf8");
sk=sk.replace(/  'apollo-search': \{[\s\S]*?\n  \},\n/,"");
fs.writeFileSync("lib/software-keys.ts",sk);
// openai-config: remove getApolloApiKey function
let oc=fs.readFileSync("lib/openai-config.ts","utf8");
oc=oc.replace(/\/\*\*\n \* Get Apollo API key from Firebase settings\n \*\/\nexport async function getApolloApiKey[\s\S]*?\n\}\n\n/,"");
fs.writeFileSync("lib/openai-config.ts",oc);
console.log("done",
  (fv.match(/apolloSearch|bookACall|alignable\b|availability:/g)||[]).length,
  (sk.match(/apollo-search/g)||[]).length,
  (oc.match(/getApolloApiKey|integrations\.apollo/g)||[]).length);
