<?php
class Receiver {
    function call($value, &$reference, $answer) {
        echo "$value:$answer;";
        $reference = 'changed';
    }
}
function prompt($object) {
    global $items, $index;
    (new Receiver)->call($object->name, $items[$index], yield 'prompt');
}
$object = (object) ['name' => 'before'];
$items = ['first', 'second'];
$index = 0;
$generator = prompt($object);
$generator->current();
$object->name = 'after';
$index = 1;
$generator->send('answer');
echo implode(',', $items), "\n";
function suppressed() {
    @('prefix' . (yield));
}
$reporting = error_reporting();
$generator = suppressed();
$generator->current();
unset($generator);
var_dump(error_reporting() === $reporting);
