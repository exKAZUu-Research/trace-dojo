import { practiceVariants } from '../../practiceVariants';

export const problems = {
  straight: {
    title: '線を描こう(1)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.前に進む();
    }
}`,
  },
  straight2: {
    title: '線を描こう(2)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.前に進む();
        亀.前に進む();
    }
}`,
  },
  stepBack: {
    title: '線を描こう(3)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.後に戻る();
    }
}`,
  },
  stepBack2: {
    title: '線を描こう(4)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.前に進む();
        亀.後に戻る();
        亀.前に進む();
        亀.前に進む();
    }
}`,
  },
  turnRight: {
    title: '線を描こう(5)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
    }
}`,
  },
  turnRight2: {
    title: '線を描こう(6)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.前に進む();
    }
}`,
  },
  turnLeftAndRight: {
    title: '線を描こう(7)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.右を向く();
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
    }
}`,
  },
  turnLeftAndRight2: {
    title: '線を描こう(8)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
    }
}`,
  },
  turnLeftAndRight3: {
    title: '線を描こう(9)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.右を向く();
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
    }
}`,
  },
  turnLeftAndRight4: {
    title: '線を描こう(10)',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle 亀 = new Turtle();
        亀.前に進む();
        亀.前に進む();
        亀.右を向く();
        亀.前に進む();
        亀.前に進む();
        亀.左を向く();
        亀.前に進む();
        亀.前に進む();
    }
}`,
  },

  ...practiceVariants(
    'practiceEasyV1Beginner1L1TerminalTurn',
    '進んで向きを変える',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
${'        t.前に進む();\n'.repeat(variant).trimEnd()}
        t.右を向く();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L1FinishBackward',
    '向きを変えて一歩戻る',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
${'        t.前に進む();\n'.repeat(variant).trimEnd()}
        t.左を向く();
        t.後に戻る();
    }
}
`
  ),
  ...practiceVariants(
    'practiceEasyV1Beginner1L1OppositeBackward',
    '反対を向いて戻る',
    (variant) => `
public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.右を向く();
        t.右を向く();
${'        t.後に戻る();\n'.repeat(variant).trimEnd()}
    }
}
`
  ),

  challengeI1ForkReturn: {
    title: '枝から戻る道',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.後に戻る();
        t.後に戻る();
        t.左を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI1BackwardEast: {
    title: '後ろ向きの横道',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.左を向く();
        t.後に戻る();
        t.後に戻る();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI1OpenArch: {
    title: 'アーチを横切る道',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.後に戻る();
        t.後に戻る();
        t.後に戻る();
    }
}`,
  },
  challengeI1OffsetNotch: {
    title: 'くぼみのある道',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI1CrossbarRetreat: {
    title: '横棒と帰り道',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.後に戻る();
        t.後に戻る();
        t.後に戻る();
        t.左を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI1ReverseHook: {
    title: '逆向きに出るフック',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.後に戻る();
        t.左を向く();
        t.前に進む();
    }
}`,
  },
  challengeI1StairRollback: {
    title: '階段を一歩戻る',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.後に戻る();
        t.左を向く();
        t.前に進む();
        t.前に進む();
    }
}`,
  },
  challengeI1BracketBranch: {
    title: '折り返して分かれる道',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.後に戻る();
        t.左を向く();
        t.後に戻る();
        t.右を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.右を向く();
        t.前に進む();
    }
}`,
  },
  challengeI1OpposedArms: {
    title: '反対向きの枝',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.前に進む();
        t.前に進む();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.後に戻る();
        t.後に戻る();
        t.右を向く();
        t.右を向く();
        t.後に戻る();
        t.前に進む();
    }
}`,
  },
  challengeI1BackwardCorner: {
    title: '後ろ歩きの角',
    program: `public class Main {
    public static void main(String[] args) {
        Turtle t = new Turtle();
        t.右を向く();
        t.前に進む();
        t.前に進む();
        t.左を向く();
        t.前に進む();
        t.前に進む();
        t.左を向く();
        t.後に戻る();
        t.右を向く();
        t.前に進む();
        t.左を向く();
        t.後に戻る();
    }
}`,
  },
} as const;
