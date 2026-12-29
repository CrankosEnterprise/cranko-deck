# Tira do binário o caminho da pasta do usuário (o compilador grava o __FILE__ nas mensagens de erro):
# o firmware compilado vai para o git (assets/firmware).
import os

Import("env")
for d, name in ((env.subst("$PROJECT_PACKAGES_DIR"), "pkg"), (env.subst("$PROJECT_DIR"), "fw")):
    for p in {d, d.replace(os.sep, "/")}:
        env.Append(CCFLAGS=["-fmacro-prefix-map=%s=%s" % (p, name)])
