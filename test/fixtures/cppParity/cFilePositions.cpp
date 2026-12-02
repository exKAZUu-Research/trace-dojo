#include <cstdio>
int main() {
  FILE* out = fopen("data.txt", "w");
  fputs("hello world\n", out);
  fclose(out);
  FILE* in = fopen("data.txt", "r");
  fseek(in, 0, SEEK_END);
  long size = ftell(in);
  fseek(in, 6, SEEK_SET);
  fseek(in, 1, SEEK_CUR);
  int c = fgetc(in);
  fseek(in, -6, SEEK_END);
  char word[8];
  fscanf(in, "%7s", word);
  printf("%ld %c %s\n", size, c, word);
  fclose(in);
  char path[FILENAME_MAX] = "data.txt";
  char buffer[BUFSIZ];
  in = fopen(path, "r");
  printf("%s", fgets(buffer, sizeof buffer, in));
  printf("%d %d %d\n", FOPEN_MAX, (int)sizeof buffer, EOF);
  fclose(in);
  FILE* log = fopen("log.txt", "w");
  fputs("héllo\n", log);
  long written = ftell(log);
  fclose(log);
  log = fopen("log.txt", "a");
  long start = ftell(log);
  fprintf(log, "%d\n", 42);
  printf("%ld %ld %ld %d\n", written, start, ftell(log), feof(log));
  fclose(log);
  out = fopen("lines.txt", "w");
  fputs("a\nb", out);
  fclose(out);
  in = fopen("lines.txt", "r");
  while (!feof(in)) {
    char* line = fgets(buffer, sizeof buffer, in);
    printf("[%s]%d ", line ? line : "NULL", feof(in));
  }
  rewind(in);
  char ch;
  while (!feof(in)) {
    int scanned = fscanf(in, "%c", &ch);
    printf("%d%d ", scanned, feof(in));
  }
  printf("\n");
  printf("%d %d %d\n", fputs("x", in), fputc('x', in), fprintf(in, "%d", 1));
  fclose(in);
}
