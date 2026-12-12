<?php
date_default_timezone_set('UTC');
foreach ([['2025-01-02T23:30:00Z', '12:00 Pacific/Kiritimati'], ['2025-01-02T02:30:00Z', '12:00 America/Los_Angeles']] as [$base, $text]) {
    echo gmdate('c', strtotime($text, strtotime($base))), "\n";
}
date_default_timezone_set('Asia/Tokyo');
echo date('Y-m-d H:i T', strtotime('+1 hour UTC', 1717243200)), "\n";
