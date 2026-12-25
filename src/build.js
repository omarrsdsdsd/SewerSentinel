// Run with Node.js to rebuild the single-file dashboard.
const fs=require("fs"),path=require("path");
let html=fs.readFileSync(path.join(__dirname,"page.html"),"utf8");
for(const file of ["controller","mqtt","app"]){
  html=html.replace("/*"+file.toUpperCase()+"*/",()=>fs.readFileSync(path.join(__dirname,file+".js"),"utf8"));
}
fs.writeFileSync(path.join(__dirname,"..","Dashboard.html"),html);
