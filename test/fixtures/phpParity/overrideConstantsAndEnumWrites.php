<?php
interface BaseContract { public function run(); const X = 1; }
interface Contract extends BaseContract {
    #[Override] public function run();
    const X = 2;
}
class Base { protected const X = 1; }
class Child extends Base implements Contract {
    public const X = 3;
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
const BOX = new stdClass;
BOX->items = [3, 1, 2];
sort(BOX->items);
echo implode(',', BOX->items), "\n";
function fill(&$value) { $value = 'filled'; }
fill(BOX->slot);
echo BOX->slot, "\n";
try { fill(Item::First->name); } catch (Error $error) { echo $error->getMessage(), "\n"; }
