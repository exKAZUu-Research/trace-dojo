<?php
interface BaseContract { public function run(); const X = 1; }
interface Contract extends BaseContract {
    #[Override] public function run();
    #[Override] const X = 2;
}
class Base { protected const X = 1; }
class Child extends Base implements Contract {
    #[Override] public const X = 3;
    #[Override] public function run() {}
}
echo Contract::X, Child::X, "\n";
enum Item { case First; }
function takeRef(&$value) {}
foreach ([1, 2] as $mode) {
    try {
        if ($mode === 1) Item::First->name = 'other';
        else takeRef(Item::First->name);
    } catch (Error $error) {
        echo "caught\n";
    }
}
