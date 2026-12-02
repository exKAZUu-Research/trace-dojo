<?php
foreach (["2025\u{00A0}02\u{00A0}3", "2025\u{202F}02\u{202F}3"] as $text) {
    echo DateTime::createFromFormat('!Y m j', $text)->format('Y-m-d'), "\n";
}
foreach (['2024-01-01', 'noon', 'UTC', '1 day', 'tomorrow'] as $text) {
    try {
        DateInterval::createFromDateString($text);
        echo "accepted\n";
    } catch (DateMalformedIntervalStringException $error) {
        echo $error->getMessage(), "\n";
    }
}
var_dump(@date_interval_create_from_date_string('noon'));
