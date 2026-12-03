<?php
fwrite(STDOUT, 'ab');
var_dump(ftell(STDOUT));
fwrite(STDOUT, 'cd');
var_dump(ftell(STDOUT));
$stream = fopen('php://stdout', 'w');
fwrite($stream, 'xyz');
var_dump(ftell($stream));
$stream = fopen('php://stderr', 'w');
fwrite($stream, 'err');
var_dump(ftell($stream));
