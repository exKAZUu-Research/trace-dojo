<?php
class State { static $value = 'before'; }
function operands() {
    global $object, $array;
    var_dump(
        str_contains($object->value, yield),
        in_array($array[0], yield),
        array_key_exists(State::$value, yield),
        sprintf('%s:%s', $object->value, yield)
    );
}
$object = (object)['value' => 'before'];
$array = ['before'];
$generator = operands();
$generator->current();
$object->value = 'after';
$generator->send('before');
$array[0] = 'after';
$generator->send(['before']);
State::$value = 'after';
$generator->send(['before' => 1]);
$object->value = 'last';
$generator->send('yes');
#[Deprecated] const LEGACY = 'x';
set_error_handler(function () { echo "deprecated\n"; return true; });
function constantOperand() { var_dump(str_contains(LEGACY, yield 'prompt')); }
$generator = constantOperand();
echo $generator->current(), "\n";
$generator->send('x');
