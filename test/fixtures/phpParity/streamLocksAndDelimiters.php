<?php
$h = fopen('php://memory', 'w+');
var_dump(flock($h, LOCK_EX | LOCK_NB, $blocked), $blocked);
file_put_contents('lock.txt', 'original');
$a = fopen('lock.txt', 'r+');
$b = fopen('lock.txt', 'r+');
var_dump(flock($a, LOCK_SH), flock($b, LOCK_SH));
var_dump(flock($a, LOCK_EX | LOCK_NB, $blocked), $blocked);
fclose($b);
var_dump(flock($a, LOCK_EX | LOCK_NB, $blocked), $blocked);
unset($a);
$c = fopen('lock.txt', 'r+');
var_dump(flock($c, LOCK_EX | LOCK_NB, $blocked), $blocked);
fclose($c);
var_dump(file_put_contents('lock.txt', 'new', LOCK_EX), file_get_contents('lock.txt'));
fwrite($h, 'abcXYZdef');
rewind($h);
var_dump(stream_get_line($h, 4, 'XYZ'), ftell($h), stream_get_line($h, 20, 'XYZ'), ftell($h));
