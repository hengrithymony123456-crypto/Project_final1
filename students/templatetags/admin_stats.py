from django import template

from students.models import Student
from courses.models import Course
from enrollments.models import Enrollment

register = template.Library()


@register.simple_tag
def admin_stats():
    """Counts shown on the admin dashboard cards."""
    return {
        'students': Student.objects.count(),
        'active_students': Student.objects.filter(is_active=True).count(),
        'courses': Course.objects.count(),
        'enrollments': Enrollment.objects.count(),
    }
