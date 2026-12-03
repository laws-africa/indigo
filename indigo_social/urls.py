from django.urls import include, path, re_path
from django.views.decorators.cache import cache_page

import indigo_social.views as views

USERNAME_PATTERN = r'(?P<username>[\w@.+-]+)'

app_name = 'indigo_social'
urlpatterns = [
    path('contributors/', include([
        path('', views.ContributorsView.as_view(), name='contributors'),
        re_path(rf'^{USERNAME_PATTERN}$', views.UserProfileView.as_view(), name='user_profile'),
        re_path(rf'^{USERNAME_PATTERN}/', include([
            path('badges/award', views.AwardBadgeView.as_view(), name='award_user_badge'),
            path('badges/unaward', views.UnawardBadgeView.as_view(), name='unaward_user_badge'),
            path('activity/', views.UserActivityView.as_view(), name='user_activity'),
            path('tasks/', views.UserTasksView.as_view(), name='user_tasks'),
            path('popup', views.UserPopupView.as_view(), name='user_popup'),
            re_path(r'^avatar/(?P<nonce>[\w@.-]+)$', cache_page(60 * 60 * 24 * 365)(views.UserProfilePhotoView.as_view()), name='user_profile_photo'),
        ])),
    ])),

    # /accounts/profile/
    path('accounts/profile/', views.UserProfileEditView.as_view(), name='edit_account'),

    path('badges/', views.BadgeListView.as_view(), name='badges'),
    re_path(r'^badges/(?P<slug>[\w-]+)/$', views.BadgeDetailView.as_view(), name='badge_detail'),
]
