<?php
$interval = new DateInterval('P1Y');
foreach (['y', 'm', 'd', 'h', 'i', 's'] as $field) $interval->$field = -1;
foreach ([-0.000001, -0.000012, 0.000001] as $fraction) {
    $interval->f = $fraction;
    echo $interval->format('%Y %M %D %H %I %S %F'), "\n";
}
