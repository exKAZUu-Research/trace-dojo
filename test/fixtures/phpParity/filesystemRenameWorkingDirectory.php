<?php
mkdir('d');
mkdir('d/sub');
chdir('d/sub');
file_put_contents('a', 'content');
rename('../../d', '../../e');
echo basename(dirname(getcwd())), ':', file_get_contents('a'), "\n";
var_dump(copy('./a', 'a'));
var_dump(@mkdir(''));
try {
    scandir('');
} catch (ValueError $error) {
    echo "empty directory rejected\n";
}
unlink('a');
chdir('../..');
rmdir('e/sub');
rmdir('e');
