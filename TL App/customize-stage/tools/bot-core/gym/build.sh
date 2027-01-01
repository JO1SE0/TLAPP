rm -f gym2
sed -e 's/^#define EX(n).*$//' -e 's/__attribute__((noinline))//g' "/home/claude/tlapp/TL App/customize-stage/tools/bot-core/core.c" > core_n.c
sed -i -E 's/\bEX\([a-zA-Z0-9_]+\) ?//g; s/static int dirty,wallGoal/static TLS int dirty,wallGoal/; s/static F NF\[40\]/static TLS F NF[40]/; s/static D gapy;/static TLS D gapy;/; s/\bnpool\(void\)/npool_(void)/; s/ void ready\(void\)/ void ready(void)/' core_n.c
sed -i "s/static D ST\\b/static TLS D ST/;s/static int rdirt/static TLS int rdirt/" core_n.c
sed -i -E 's/static Plan PL\[256\]/static TLS Plan PL[256]/; s/static TLS D ST\[16\]|static D ST\[16\]/static TLS D ST[16]/; s/static D IN\[16\]/static TLS D IN[16]/; s/static int dirt;/static TLS int dirt;/; s/int hit=dirty;wallGoal=0;/int hit=wok?0:dirty;wallGoal=0;/; s/vy\*=-C\[re_\];hit=1;/vy*=-C[re_];hit=wok?0:1;/; s/\(d\?-150:v\)/(d\&\&!wok?-150:v)/; s/^static TLS int dirty/static TLS int wok; static TLS int dirty/' core_n.c
sed -i "s/static int pegada/static TLS int pegada/" core_n.c
gcc -O3 -march=native -mprefer-vector-width=512 -ffast-math -I. -w -o gym2 gym.c -lm -lpthread 2>&1 | grep error | head -20
