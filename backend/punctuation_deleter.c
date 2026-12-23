/* Optional text preparation utility. Use stdin/stdout to keep input files intact. */
#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>

/* Collapse white space and terminate each nonempty sentence exactly once.
   UTF-8 bytes other than the ASCII delimiters are passed through unchanged. */
static int normalize(void) {
    int c;
    int writing = 0, pending_space = 0;
    while ((c = getchar()) != EOF) {
        if (isspace((unsigned char)c)) {
            pending_space = writing;
        } else if (c == '.' || c == '?' || c == '!') {
            if (writing && fputs(".\n", stdout) == EOF) return 0;
            writing = pending_space = 0;
        } else {
            if (pending_space && putchar(' ') == EOF) return 0;
            if (putchar(c) == EOF) return 0;
            writing = 1;
            pending_space = 0;
        }
    }
    if (ferror(stdin)) return 0;
    if (writing && fputs(".\n", stdout) == EOF) return 0;
    return fflush(stdout) == 0;
}

int main(void) {
    if (normalize()) return EXIT_SUCCESS;
    perror("Text conversion failed");
    return EXIT_FAILURE;
}
