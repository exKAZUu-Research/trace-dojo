#include <cstdio>
int main() {
  FILE* out = fopen("data.txt", "w");
  fputs("hello world\n", out);
  fclose(out);
  FILE* in = fopen("data.txt", "r");
  int c = fgetc(in);
  char word[8];
  fscanf(in, "%7s", word);
  printf("%c %s\n", c, word);
  fclose(in);
  char path[FILENAME_MAX] = "data.txt";
  char buffer[BUFSIZ];
  in = fopen(path, "r");
  printf("%s", fgets(buffer, sizeof buffer, in));
  printf("%d %d %d\n", FOPEN_MAX, (int)sizeof buffer, EOF);
  fclose(in);
  FILE* log = fopen("log.txt", "w");
  fputs("héllo\n", log);
  fclose(log);
  log = fopen("log.txt", "a");
  fprintf(log, "%d\n", 42);
  printf("%d\n", feof(log));
  fclose(log);
  in = fopen("log.txt", "r");
  while (fgets(buffer, sizeof buffer, in)) printf("<%s>", buffer);
  printf("\n");
  fclose(in);
  out = fopen("lines.txt", "w");
  fputs("a\nb", out);
  fclose(out);
  in = fopen("lines.txt", "r");
  while (!feof(in)) {
    char* line = fgets(buffer, sizeof buffer, in);
    printf("[%s]%d ", line ? line : "NULL", feof(in));
  }
  printf("%d\n", ferror(in));
  fclose(in);
  in = fopen("lines.txt", "r");
  char ch;
  while (!feof(in)) {
    int scanned = fscanf(in, "%c", &ch);
    printf("%d%d ", scanned, feof(in));
  }
  printf("\n");
  printf("%d %d %d\n", fputs("x", in), fputc('x', in), fprintf(in, "%d", 1));
  printf("%d\n", ferror(in));
  fclose(in);
  out = fopen("flushed.txt", "w");
  fputs("abc", out);
  printf("%d %d %d\n", fgetc(out), fgets(buffer, sizeof buffer, out) == NULL, feof(out));
  printf("%d\n", ferror(out));
  fflush(out);
  in = fopen("flushed.txt", "r");
  printf("[%s]\n", fgets(buffer, sizeof buffer, in));
  fclose(in);
  fclose(out);
  out = fopen("all.txt", "w");
  fputs("def", out);
  fflush(NULL);
  in = fopen("all.txt", "r");
  printf("[%s]\n", fgets(buffer, sizeof buffer, in));
  fclose(in);
  fclose(out);
}
