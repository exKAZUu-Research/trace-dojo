<?php
class SubDate extends DateTimeImmutable {
    public function __clone() { echo "cloned\n"; }
}
$interval = DateInterval::createFromDateString('next Monday');
foreach ([new DateTime('2024-01-10'), new SubDate('2024-01-10')] as $date) {
    try {
        $result = $date->sub($interval);
    } catch (DateInvalidOperationException $error) {
        echo $error->getMessage(), "\n";
    }
    echo $date->format('Y-m-d'), "\n";
}
$date = new DateTime('2024-01-10');
echo @date_sub($date, $interval)->format('Y-m-d'), "\n";
$date = new SubDate('2024-01-10');
echo $date->sub(new DateInterval('P1D'))->format('Y-m-d'), "\n";
