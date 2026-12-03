<?php
$zone = new DateTimeZone('Europe/Berlin');
foreach ([['2024-03-31 00:00', '2024-03-31 04:00'], ['2024-10-27 00:00', '2024-10-27 04:00']] as [$start, $end]) {
    $first = new DateTime($start, $zone);
    $second = new DateTime($end, $zone);
    echo $first->diff($second)->format('%a %d %h %i'), "\n";
}
$london = new DateTime('2024-10-27 00:30', new DateTimeZone('Europe/London'));
$london->modify('+1 hour');
echo $london->format('H:i T U'), "\n";
foreach (['Europe/Istanbul', 'Asia/Dubai', 'Europe/Lisbon'] as $name) {
    $date = (new DateTime('@1700000000'))->setTimezone(new DateTimeZone($name));
    echo $name, ' ', $date->format('T'), "\n";
}
foreach (['Africa/Cairo', 'America/Port-au-Prince', 'Europe/Chisinau'] as $name) {
    foreach (['2024-01-03T10:46:40Z', '2024-07-03T10:46:40Z'] as $instant) {
        $date = (new DateTime($instant))->setTimezone(new DateTimeZone($name));
        echo $name, ' ', $date->format('c T I'), "\n";
    }
}
