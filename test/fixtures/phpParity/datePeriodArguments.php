<?php
$start = new DateTime('2024-01-01');
$interval = new DateInterval('P1D');
foreach ([[$start, new stdClass, 1], [new stdClass, $interval, 1], [$start, $interval, new stdClass], [$start, $interval]] as $args) {
    try { new DatePeriod(...$args); } catch (TypeError $error) { echo "type error\n"; }
}
foreach (['2', 2.0, true] as $count) {
    foreach (new DatePeriod($start, $interval, $count) as $date) echo $date->format('d'), ',';
    echo "\n";
}
foreach (new DatePeriod($start, $interval, 2, '1') as $date) echo $date->format('d'), ',';
echo "\n";
