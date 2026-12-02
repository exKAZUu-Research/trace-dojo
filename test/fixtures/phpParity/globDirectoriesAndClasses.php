<?php
mkdir('d'); mkdir('d/sub'); file_put_contents('a.txt', '1');
file_put_contents('d/x.txt', '1'); touch('.hid'); touch('7.txt');
foreach (['*/', 'd/*/', 'd/', '[[:alpha:]].txt', '[[:digit:]].txt', '.*'] as $pattern) {
    echo json_encode(glob($pattern)), "\n";
}
echo json_encode(glob('*/', GLOB_MARK)), "\n";
