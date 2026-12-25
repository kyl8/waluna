package dev.kyl8.waluna.mobile.ui.library

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneOffset

private val WeekdaysPt = listOf("D", "S", "T", "Q", "Q", "S", "S")
private val MonthsPt = listOf(
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
)
private val MonthsShortPt = listOf(
    "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
    "Jul", "Ago", "Set", "Out", "Nov", "Dez",
)

private enum class DatePickerMode { DAYS, MONTHS, YEARS }

/**
 * Custom monochrome Waluna date field + calendar bottom sheet matching Desktop's LibraryDatePicker
 * (Days / Months / Years views + Today & Clear quick actions).
 */
@Composable
fun WalunaDatePickerField(
    label: String,
    epochMs: Long?,
    onChange: (Long?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var open by remember { mutableStateOf(false) }
    val selectedDate = remember(epochMs) { epochMsToLocalDate(epochMs) }
    val display = remember(selectedDate) {
        selectedDate?.let {
            "%02d/%02d/%04d".format(it.dayOfMonth, it.monthValue, it.year)
        }.orEmpty()
    }

    Column(modifier) {
        Text(label, color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
        Row(
            Modifier
                .fillMaxWidth()
                .padding(top = 6.dp)
                .height(42.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .walunaPressable { open = true }
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = display.ifBlank { "dd/mm/aaaa" },
                color = if (display.isNotBlank()) WalunaColors.Text else WalunaColors.TextFaint,
                style = WalunaTypography.Meta,
            )
            WalunaGlyph(WalunaIcon.CALENDAR, Modifier.size(14.dp), WalunaColors.TextFaint)
        }
    }

    if (open) {
        WalunaCalendarPickerSheet(
            title = label,
            selected = selectedDate,
            onDismiss = { open = false },
            onSelect = { date ->
                onChange(date?.atStartOfDay(ZoneOffset.UTC)?.toInstant()?.toEpochMilli())
                open = false
            },
        )
    }
}

@Composable
private fun WalunaCalendarPickerSheet(
    title: String,
    selected: LocalDate?,
    onDismiss: () -> Unit,
    onSelect: (LocalDate?) -> Unit,
) {
    val today = remember { LocalDate.now() }
    val initial = selected ?: today
    var mode by remember { mutableStateOf(DatePickerMode.DAYS) }
    var viewYear by remember { mutableIntStateOf(initial.year) }
    var viewMonth by remember { mutableIntStateOf(initial.monthValue) } // 1..12
    var yearPageStart by remember { mutableIntStateOf((initial.year / 12) * 12) }

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(title, color = WalunaColors.TextFaint, style = WalunaTypography.Meta)

            // Header with clickable Month & Year selectors + Prev/Next arrows
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    Modifier.weight(1f),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        MonthsPt[viewMonth - 1],
                        color = WalunaColors.Text,
                        style = WalunaTypography.Section,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (mode == DatePickerMode.MONTHS) Color.White.copy(alpha = 0.1f) else Color.Transparent)
                            .walunaPressable {
                                mode = if (mode == DatePickerMode.MONTHS) DatePickerMode.DAYS else DatePickerMode.MONTHS
                            }
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                    )
                    Text(
                        viewYear.toString(),
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Section,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (mode == DatePickerMode.YEARS) Color.White.copy(alpha = 0.1f) else Color.Transparent)
                            .walunaPressable {
                                yearPageStart = (viewYear / 12) * 12
                                mode = if (mode == DatePickerMode.YEARS) DatePickerMode.DAYS else DatePickerMode.YEARS
                            }
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    CalendarNavBtn(WalunaIcon.CHEVRON_LEFT) {
                        when (mode) {
                            DatePickerMode.DAYS -> {
                                val prev = YearMonth.of(viewYear, viewMonth).minusMonths(1)
                                viewYear = prev.year
                                viewMonth = prev.monthValue
                            }
                            DatePickerMode.MONTHS -> viewYear -= 1
                            DatePickerMode.YEARS -> yearPageStart -= 12
                        }
                    }
                    CalendarNavBtn(WalunaIcon.CHEVRON_RIGHT) {
                        when (mode) {
                            DatePickerMode.DAYS -> {
                                val next = YearMonth.of(viewYear, viewMonth).plusMonths(1)
                                viewYear = next.year
                                viewMonth = next.monthValue
                            }
                            DatePickerMode.MONTHS -> viewYear += 1
                            DatePickerMode.YEARS -> yearPageStart += 12
                        }
                    }
                }
            }

            when (mode) {
                DatePickerMode.DAYS -> {
                    val ym = remember(viewYear, viewMonth) { YearMonth.of(viewYear, viewMonth) }
                    val firstDayOffset = remember(ym) { ym.atDay(1).dayOfWeek.value % 7 } // Sunday = 0
                    val daysInMonth = ym.lengthOfMonth()
                    val prevYm = remember(ym) { ym.minusMonths(1) }
                    val prevMonthDays = prevYm.lengthOfMonth()

                    val cells = remember(ym) {
                        buildList<Pair<LocalDate, Boolean>> {
                            for (i in firstDayOffset - 1 downTo 0) {
                                add(prevYm.atDay(prevMonthDays - i) to false)
                            }
                            for (d in 1..daysInMonth) {
                                add(ym.atDay(d) to true)
                            }
                            val nextYm = ym.plusMonths(1)
                            var nextDay = 1
                            while (size < 42) {
                                add(nextYm.atDay(nextDay++) to false)
                            }
                        }
                    }

                    // Weekday headers
                    Row(Modifier.fillMaxWidth()) {
                        WeekdaysPt.forEach { wd ->
                            Text(
                                wd,
                                color = WalunaColors.TextFaint,
                                style = WalunaTypography.Micro,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }

                    // 6x7 day grid
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        cells.chunked(7).forEach { week ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                week.forEach { (date, inMonth) ->
                                    val isSelected = selected == date
                                    val isToday = today == date
                                    Box(
                                        Modifier
                                            .weight(1f)
                                            .aspectRatio(1.15f)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(
                                                when {
                                                    isSelected -> WalunaColors.Accent
                                                    isToday -> Color.White.copy(alpha = 0.08f)
                                                    else -> Color.Transparent
                                                },
                                            )
                                            .walunaPressable { onSelect(date) },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            date.dayOfMonth.toString(),
                                            color = when {
                                                isSelected -> WalunaColors.Background
                                                inMonth -> WalunaColors.Text
                                                else -> WalunaColors.TextFaint.copy(alpha = 0.45f)
                                            },
                                            style = WalunaTypography.Meta.copy(
                                                fontWeight = if (isSelected || isToday) FontWeight.Bold else FontWeight.Medium,
                                            ),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                DatePickerMode.MONTHS -> {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        (1..12).chunked(3).forEach { rowMonths ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                rowMonths.forEach { m ->
                                    val active = m == viewMonth
                                    Box(
                                        Modifier
                                            .weight(1f)
                                            .height(42.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(if (active) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
                                            .walunaPressable {
                                                viewMonth = m
                                                mode = DatePickerMode.DAYS
                                            },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            MonthsShortPt[m - 1],
                                            color = if (active) WalunaColors.Background else WalunaColors.Text,
                                            style = WalunaTypography.Meta,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                DatePickerMode.YEARS -> {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        (yearPageStart until yearPageStart + 12).chunked(3).forEach { rowYears ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                rowYears.forEach { y ->
                                    val active = y == viewYear
                                    Box(
                                        Modifier
                                            .weight(1f)
                                            .height(42.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(if (active) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
                                            .walunaPressable {
                                                viewYear = y
                                                mode = DatePickerMode.MONTHS
                                            },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            y.toString(),
                                            color = if (active) WalunaColors.Background else WalunaColors.Text,
                                            style = WalunaTypography.Meta,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Footer: Limpar + Hoje
            Row(
                Modifier.fillMaxWidth().padding(top = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (selected != null) {
                    Text(
                        "Limpar",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .walunaPressable { onSelect(null) }
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
                Spacer(Modifier.weight(1f))
                Text(
                    "Hoje",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Meta,
                    modifier = Modifier
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(Color.White.copy(alpha = 0.08f))
                        .walunaPressable { onSelect(today) }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun CalendarNavBtn(icon: WalunaIcon, onClick: () -> Unit) {
    Box(
        Modifier
            .size(34.dp)
            .clip(CircleShape)
            .background(Color.White.copy(alpha = 0.05f))
            .walunaPressable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        WalunaGlyph(icon, Modifier.size(14.dp), WalunaColors.TextSecondary)
    }
}

internal fun epochMsToLocalDate(epochMs: Long?): LocalDate? {
    if (epochMs == null || epochMs <= 0L) return null
    return runCatching { Instant.ofEpochMilli(epochMs).atZone(ZoneOffset.UTC).toLocalDate() }.getOrNull()
}
