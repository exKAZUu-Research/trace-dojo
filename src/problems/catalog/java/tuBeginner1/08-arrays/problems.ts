import { practiceVariants } from '../../practiceVariants';
import { generation } from '../../selectors';

export const problems = {
  array1: {
    title: '配列を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int[] arr = { 2, <1-2>, <1-2> };
        for (int i = 0; i < arr.length; i++) {
            N歩前に進める(t, arr[i]);
            t.右を向く();
        }
    }
    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
}`,
  },
  array2: {
    title: '配列を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int[] arr = { <4-5>, <3-4>, <3-4> };
        for (int i = 0; i < arr.length; i++) {
            N歩前に進める(t, arr[i]);
            t.右を向く();
        }
    }
    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
}`,
  },
  array3: {
    title: '配列を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int[] arr = { 0, 1, 0, 2, 0 };
        for (int i = 0; i < arr.length; i++) {
            switch (arr[i]) {
                case 0:
                    t.前に進む(); break;
                case 1:
                    t.右を向く(); break;
                case 2:
                    t.左を向く(); break;
            }
        }
    }
}`,
  },
  array4: {
    title: '配列を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int[] arr = { 0, 1, 0, 2, 0 };
        for (int cmd : arr) {
            switch (cmd) {
                case 0:
                    t.前に進む(); break;
                case 1:
                    t.右を向く(); break;
                case 2:
                    t.左を向く(); break;
            }
        }
    }
}`,
  },
  array5: {
    title: '配列を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        int[] arr = { 0, 1, 0, 2, 0, 3, 0 };
        int steps = 1;
        for (int cmd : arr) {
            switch (cmd) {
                case 0:
                    for (int i = 0; i < steps; i++) {
                        t.前に進む();
                    }
                    break;
                case 1:
                    t.右を向く(); break;
                case 2:
                    t.左を向く(); break;
                case 3:
                    steps++; break;
            }
        }
    }
}`,
  },
  string1: {
    title: '文字列を使おう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        String s = "frflf";
        for (int i = 0; i < s.length(); i++) {
            switch (s.charAt(i)) {
                case 'f':
                    t.前に進む(); break;
                case 'r':
                    t.右を向く(); break;
                case 'l':
                    t.左を向く(); break;
            }
        }
    }
}`,
  },
  string2: {
    title: '文字列を使おう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        String s = "ffbrfl";
        for (int i = 0; i < s.length(); i++) {
            switch (s.charAt(i)) {
                case 'f':
                    t.前に進む(); break;
                case 'r':
                    t.右を向く(); break;
                case 'l':
                    t.左を向く(); break;
                case 'b':
                    t.後に戻る(); break;
            }
        }
    }
}`,
  },
  string3: {
    title: '文字列を使おう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        String s = "frflf";
        for (char ch : s.toCharArray()) {
            switch (ch) {
                case 'f':
                    t.前に進む(); break;
                case 'r':
                    t.右を向く(); break;
                case 'l':
                    t.左を向く(); break;
            }
        }
    }
}`,
  },
  string4: {
    title: '文字列を使おう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        String[] cmds = { "ri", "aa", "fo" };
        for (String cmd : cmds) {
            t.前に進む();
            parse(t, cmd);
        }
    }
    static void parse(Turtle t, String c) {
        if (c.equals("fo"))
            t.前に進む();
        else if (c.equals("ri"))
            t.右を向く();
    }
}`,
  },
  string5: {
    title: '文字列を使おう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        String[] cmds = { "ri", "add", "fo", "add", "le", "fo", "fo" };
        int x = 0;
        for (String cmd : cmds) {
            parse(t, cmd, x);
            if (cmd.equals("add")) {
                x++;
            }
        }
    }
    static void parse(Turtle t, String c, int x) {
        if (c.equals("fo"))
            N歩前に進める(t, x);
        else if (c.equals("ri"))
            t.右を向く();
        else if (c.equals("le"))
            t.左を向く();
    }
    static void N歩前に進める(Turtle t, int n) {
        for (int i = 0; i < n; i++) {
            t.前に進む();
        }
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L8ReadCell',
    '配列の一つを読む',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int[] values = {1, 2, 3};
        int selected = values[${variant - 1}];
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L8ReplaceCell',
    '配列の一つを置き換える',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int[] values = {0, 0, 0};
        values[1] = ${variant};
        int selected = values[1];
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L8StringLength',
    '文字列の長さを読む',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        String word = ${['"a"', '"ab"', '"abc"'][variant - 1]};
        int length = word.length();
    }
}
`
  ),

  challengeI8ReverseArray: {
    generation: generation.arrays,
    title: '後ろから読む配列',
    program: `public class Main {
    public static void main(String[] args) {
        int[] values = {1, 2, 3};
        int x = 0;
        for (int i = values.length - 1; i >= 1; i--) {
            x = values[i] - x;
        }
        Turtle t = new Turtle(x + 2, 1);
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI8MutateBeforeRead: {
    generation: generation.arrays,
    title: '書き換えてから読む',
    program: `public class Main {
    public static void main(String[] args) {
        int[] values = {1, 2};
        values[0] = values[1] + 1;
        int total = 0;
        for (int i = 0; i < values.length; i++) {
            total += values[i];
        }
        Turtle t = new Turtle(total, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI8AdjacentComparison: {
    generation: generation.arrays,
    title: '隣の値を比べる',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        int[] values = {1, 3, 2};
        for (int i = 0; i < values.length - 1; i++) {
            if (values[i] < values[i + 1]) {
                t.右を向く();
            }
            t.前に進む();
        }
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI8FirstMatch: {
    generation: generation.arrays,
    title: '最初の一致を探す',
    program: `public class Main {
    public static void main(String[] args) {
        int[] values = {2, 4, 4};
        int found = 0;
        for (int i = 0; i < values.length; i++) {
            if (values[i] == 4) {
                found = i;
                break;
            }
        }
        Turtle t = new Turtle(found, 2);
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI8CopiedElement: {
    generation: generation.arrays,
    title: '要素のコピー',
    program: `public class Main {
    public static void main(String[] args) {
        int[] values = {2, 3};
        int copied = values[0];
        copied++;
        int x = values[0];
        int y = copied;
        Turtle t = new Turtle(x, y);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.後に戻る();
    }
}`,
  },
  challengeI8CharacterCount: {
    generation: generation.arrays,
    title: '文字を数える',
    program: `public class Main {
    public static void main(String[] args) {
        String text = "aba";
        int count = 0;
        for (int i = 0; i < text.length(); i++) {
            if (text.charAt(i) == 'a') {
                count++;
            }
        }
        Turtle t = new Turtle(count, 1);
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI8ReverseCharacters: {
    generation: generation.arrays,
    title: '文字列を逆に読む',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle(2, 2);
        String text = "oxo";
        for (int i = text.length() - 1; i >= 0; i--) {
            if (text.charAt(i) == 'x') {
                t.左を向く();
            } else {
                t.前に進む();
            }
        }
        t.後に戻る();
    }
}`,
  },
  challengeI8StringEquality: {
    generation: generation.arrays,
    title: '文字列の一致で選ぶ',
    program: `public class Main {
    public static void main(String[] args) {
        String label = "east";
        int[] positions = {1, 4};
        int index = 0;
        if (label.equals("east")) {
            index = 1;
        }
        Turtle t = new Turtle(positions[index], 2);
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI8WordLengths: {
    generation: generation.arrays,
    title: '単語の長さの合計',
    program: `public class Main {
    public static void main(String[] args) {
        String[] words = {"go", "up"};
        int total = 0;
        for (int i = 0; i < words.length; i++) {
            total += words[i].length();
        }
        Turtle t = new Turtle(total, 1);
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI8DelimiterStop: {
    generation: generation.arrays,
    title: '区切りで止める',
    program: `public class Main {
    public static void main(String[] args) {
        String text = "ab|c";
        int count = 0;
        for (int i = 0; i < text.length(); i++) {
            if (text.charAt(i) == '|') {
                break;
            }
            count++;
        }
        Turtle t = new Turtle(count, 2);
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
} as const;
