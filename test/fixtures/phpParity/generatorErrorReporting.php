<?php
set_error_handler(function ($level, $message) {
    if ($level & error_reporting()) echo "warning reported\n";
    return true;
});
function values() {
    echo @(error_reporting() . ':' . (yield 'prompt') . ':' . error_reporting() . $missing), ";\n";
}
error_reporting(E_ALL);
$generator = values();
$generator->current();
error_reporting(E_WARNING | E_ERROR);
$generator->send('yes');
echo error_reporting(), "\n";
set_error_handler(function () { echo "handled\n"; return true; });
#[NoDiscard] function result($x) { echo "ran:$x\n"; return 1; }
function discarded() { @result(yield 'prompt'); }
$generator = discarded();
echo $generator->current(), "\n";
$generator->send('yes');
@result('ordinary');
